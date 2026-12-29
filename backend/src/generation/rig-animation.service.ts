import { Injectable, Logger } from '@nestjs/common';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { MediaAssetType, MediaProcessingStatus, Prisma, StorageProviderType } from '@prisma/client';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { getEnv } from '../config/env.config';
import { PrismaService } from '../database/prisma.service';
import { MediaService } from '../media/media.service';
import { LocalStorageProvider } from '../storage/local-storage.provider';
import { LipSyncFrame, LipSyncService } from './lip-sync.service';

export type EntitySpecies = 'HUMAN' | 'BIRD' | 'ANIMAL' | 'ROBOT' | 'FANTASY' | 'OTHER';
export type EnvType =
  | 'sunny_garden'
  | 'village_street'
  | 'forest'
  | 'house_interior'
  | 'school'
  | 'mountain'
  | 'moon_surface'
  | 'other';

export interface SceneEntityInstruction {
  name: string;
  species: EntitySpecies;
  appearance: string;
  action: string;
  position: 'left' | 'center' | 'right' | 'sky';
  startPosition?: 'left' | 'center' | 'right' | 'sky';
  endPosition?: 'left' | 'center' | 'right' | 'sky';
  startTimeSec?: number;
  endTimeSec?: number;
  targetObject?: string;
  expression?: string;
  characterId?: string;
}

const RENDERER_VERSION = '2.1.0';

function easeInOutCubic(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export interface ParsedSceneInstructions {
  environmentType: EnvType;
  timeOfDay: 'day' | 'sunset' | 'night';
  weather: 'clear' | 'rain' | 'wind' | 'snow' | 'space';
  lighting: string;
  entities: SceneEntityInstruction[];
  props: string[];
  actions: string[];
}

export interface CharacterRigSpec {
  id: string;
  name: string;
  species: EntitySpecies;
  scale: number;
  skinColor: string;
  hairColor: string;
  shirtColor: string;
  pantsColor: string;
  accentColor: string;
  hasBeard: boolean;
  isElderly: boolean;
  isChild: boolean;
}

const SHIRT_PALETTE = ['#2b6cb0', '#2f855a', '#c05621', '#6b46c1', '#9b2c2c', '#2c7a7b'];
const PANTS_PALETTE = ['#1e3a8a', '#2d3748', '#4a5568', '#234e52', '#1a202c'];

@Injectable()
export class RigAnimationService {
  private readonly logger = new Logger(RigAnimationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly localStorage: LocalStorageProvider,
    private readonly mediaService: MediaService,
    private readonly lipSync: LipSyncService
  ) {}

  buildCharacterRigSpec(char: {
    id: string;
    name: string;
    species?: string;
    ageGroup?: string;
    appearance: string;
    colorPalette?: string;
  }): CharacterRigSpec {
    const hash = crypto.createHash('sha256').update(char.id).digest();
    const text = `${char.name} ${char.ageGroup ?? ''} ${char.appearance} ${char.colorPalette ?? ''}`.toLowerCase();

    let species: EntitySpecies = 'HUMAN';
    if (char.species === 'ROBOT') species = 'ROBOT';
    else if (char.species === 'BIRD') species = 'BIRD';
    else if (char.species === 'ANIMAL') species = 'ANIMAL';
    else if (char.species === 'FANTASY') species = 'FANTASY';
    else if (/robot|android|mech/.test(text)) species = 'ROBOT';
    else if (/bird|sparrow|pigeon|dove|parinda/.test(text)) species = 'BIRD';

    const isChild = /child|boy|girl|young|kid|teen/.test(text) && !/elder|old/.test(text);
    const isElderly = /elder|old|aged|grandfather|grandmother|buzurg/.test(text);
    const hasBeard = /beard|mustache|elder|old|man|uncle/.test(text) && !isChild && species === 'HUMAN';

    // Expressive, prominent scale for 720x1280 vertical framing
    const scale = isChild ? 1.15 : isElderly ? 1.28 : 1.32;
    const skinColor = isElderly ? '#d6a582' : '#e0ac87';
    const hairColor = isElderly ? '#d9dce0' : '#1f232a';

    let shirtColor = SHIRT_PALETTE[hash[0] % SHIRT_PALETTE.length];
    if (/blue|teal|sky/.test(text)) shirtColor = '#2563eb';
    else if (/green|olive/.test(text)) shirtColor = '#16a34a';
    else if (/red|crimson|maroon/.test(text)) shirtColor = '#dc2626';
    else if (/white|cream|linen/.test(text)) shirtColor = '#e2e8f0';
    else if (/brown|earth|ochre/.test(text)) shirtColor = '#8b5a2b';
    else if (/yellow|gold/.test(text)) shirtColor = '#d97706';

    let pantsColor = PANTS_PALETTE[hash[1] % PANTS_PALETTE.length];
    if (/shalwar kameez/i.test(text) && /blue/i.test(text)) {
      pantsColor = '#1d4ed8';
    }

    const accentColor = /white/.test(text) ? '#f8fafc' : '#fbbf24';

    return {
      id: char.id,
      name: char.name,
      species,
      scale,
      skinColor,
      hairColor,
      shirtColor,
      pantsColor,
      accentColor,
      hasBeard,
      isElderly,
      isChild,
    };
  }

  parseSceneInstructions(scene: {
    title: string;
    backgroundPrompt: string;
    imagePrompt: string;
    motionPrompt: string;
    shots: Array<{ environment: string; propsJson: unknown; actions: string; lighting: string }>;
  }): ParsedSceneInstructions {
    const shot = scene.shots?.[0];
    if (shot?.environment) {
      try {
        const parsed = JSON.parse(shot.environment) as {
          environmentType?: EnvType;
          timeOfDay?: 'day' | 'sunset' | 'night';
          weather?: 'clear' | 'rain' | 'wind' | 'snow' | 'space';
          entities?: SceneEntityInstruction[];
        };
        if (parsed && typeof parsed === 'object' && parsed.environmentType) {
          return {
            environmentType: parsed.environmentType,
            timeOfDay: parsed.timeOfDay ?? 'day',
            weather: parsed.weather ?? 'clear',
            lighting: shot.lighting || 'natural',
            entities: Array.isArray(parsed.entities) ? parsed.entities : [],
            props: Array.isArray(shot.propsJson) ? (shot.propsJson as string[]) : [],
            actions: shot.actions
              ? shot.actions.split(',').map((s) => s.trim()).filter(Boolean)
              : [],
          };
        }
      } catch {
        // Legacy plain-text environment; fall through to keyword inference
      }
    }

    const text = `${scene.title} ${scene.backgroundPrompt} ${scene.imagePrompt} ${scene.motionPrompt}`.toLowerCase();
    const environmentType: EnvType = /moon|lunar|crater|astronaut|space/.test(text)
      ? 'moon_surface'
      : /garden|yard|flower|plant|seed|lawn/.test(text)
      ? 'sunny_garden'
      : /forest|woods|jungle/.test(text)
      ? 'forest'
      : /mountain|hill|peak/.test(text)
      ? 'mountain'
      : /inside|room|interior|kitchen/.test(text)
      ? 'house_interior'
      : 'village_street';

    const timeOfDay: 'day' | 'sunset' | 'night' =
      environmentType === 'moon_surface' || /night|midnight|dark|power outage/.test(text)
        ? 'night'
        : /sunset|dusk|evening/.test(text)
        ? 'sunset'
        : 'day';

    const weather: 'clear' | 'rain' | 'wind' | 'snow' | 'space' =
      environmentType === 'moon_surface'
        ? 'space'
        : /rain|storm|barish/.test(text)
        ? 'rain'
        : 'clear';

    return {
      environmentType,
      timeOfDay,
      weather,
      lighting: timeOfDay === 'day' ? 'warm sunlight' : 'ambient',
      entities: [],
      props: [],
      actions: [],
    };
  }

  private drawEnvironment(
    ctx: any,
    w: number,
    h: number,
    instr: ParsedSceneInstructions,
    camShiftX: number,
    t: number
  ) {
    const groundY = h * 0.62;

    if (instr.environmentType === 'moon_surface') {
      // Deep space sky
      const sky = ctx.createLinearGradient(0, 0, 0, groundY);
      sky.addColorStop(0, '#020617');
      sky.addColorStop(1, '#0f172a');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, groundY);

      // Twinkling stars
      for (let i = 0; i < 65; i++) {
        const sx = ((i * 113 + 31) % w);
        const sy = ((i * 89 + 17) % (groundY * 0.85));
        const alpha = 0.45 + 0.5 * Math.abs(Math.sin(t * 1.8 + i));
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
        ctx.beginPath();
        ctx.arc(sx, sy, (i % 3 === 0 ? 2.2 : 1.3), 0, Math.PI * 2);
        ctx.fill();
      }

      // Earth in the sky
      const earthX = w * 0.74 + camShiftX * 0.25;
      const earthY = h * 0.16;
      const earthR = 74;
      const earthGlow = ctx.createRadialGradient(earthX, earthY, earthR * 0.8, earthX, earthY, earthR * 1.45);
      earthGlow.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
      earthGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = earthGlow;
      ctx.beginPath();
      ctx.arc(earthX, earthY, earthR * 1.45, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.arc(earthX, earthY, earthR, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(earthX - earthR, earthY - earthR, earthR * 2, earthR * 2);
      // Continents
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.ellipse(earthX - 18, earthY - 10, 26, 18, 0.4, 0, Math.PI * 2);
      ctx.ellipse(earthX + 24, earthY + 14, 22, 26, -0.3, 0, Math.PI * 2);
      ctx.fill();
      // Clouds
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.ellipse(earthX + 8, earthY - 28, 34, 9, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Distant lunar ridge
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(0, groundY);
      ctx.quadraticCurveTo(w * 0.3, groundY - 70, w * 0.65, groundY - 25);
      ctx.quadraticCurveTo(w * 0.85, groundY - 60, w, groundY - 10);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.fill();

      // Lunar surface
      const moonGround = ctx.createLinearGradient(0, groundY, 0, h);
      moonGround.addColorStop(0, '#64748b');
      moonGround.addColorStop(1, '#334155');
      ctx.fillStyle = moonGround;
      ctx.fillRect(0, groundY, w, h - groundY);

      // Craters
      ctx.fillStyle = '#475569';
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      for (const cr of [
        { x: 140, y: groundY + 95, rx: 64, ry: 20 },
        { x: 520, y: groundY + 160, rx: 85, ry: 25 },
        { x: 280, y: groundY + 260, rx: 50, ry: 15 },
      ]) {
        ctx.beginPath();
        ctx.ellipse(cr.x + camShiftX * 0.5, cr.y, cr.rx, cr.ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      return;
    }

    // Sky for Earth environments
    const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);
    if (instr.timeOfDay === 'day') {
      skyGrad.addColorStop(0, '#38bdf8');
      skyGrad.addColorStop(0.65, '#7dd3fc');
      skyGrad.addColorStop(1, '#fef3c7');
    } else if (instr.timeOfDay === 'sunset') {
      skyGrad.addColorStop(0, '#312e81');
      skyGrad.addColorStop(0.55, '#c2410c');
      skyGrad.addColorStop(1, '#fbbf24');
    } else {
      skyGrad.addColorStop(0, '#070b14');
      skyGrad.addColorStop(0.65, '#111827');
      skyGrad.addColorStop(1, '#1f2937');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, groundY);

    // Sun during day, moon/stars at night
    if (instr.timeOfDay === 'day') {
      const sunX = w * 0.8 + camShiftX * 0.2;
      const sunY = h * 0.13;
      const sunGlow = ctx.createRadialGradient(sunX, sunY, 16, sunX, sunY, 130);
      sunGlow.addColorStop(0, 'rgba(254, 240, 138, 1)');
      sunGlow.addColorStop(0.35, 'rgba(253, 224, 71, 0.55)');
      sunGlow.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = sunGlow;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 130, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(sunX, sunY, 44, 0, Math.PI * 2);
      ctx.fill();

      // Fluffy clouds
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      for (const cl of [
        { x: (160 + t * 12) % (w + 120) - 60, y: h * 0.16, r: 34 },
        { x: (420 + t * 8) % (w + 120) - 60, y: h * 0.24, r: 28 },
      ]) {
        ctx.beginPath();
        ctx.arc(cl.x, cl.y, cl.r, 0, Math.PI * 2);
        ctx.arc(cl.x + 28, cl.y - 10, cl.r * 0.9, 0, Math.PI * 2);
        ctx.arc(cl.x + 54, cl.y, cl.r * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Background hills / trees / house depending on environmentType
    ctx.save();
    ctx.translate(camShiftX * 0.4, 0);
    if (instr.environmentType === 'sunny_garden' || instr.environmentType === 'forest') {
      // Lush distant hills
      ctx.fillStyle = instr.timeOfDay === 'day' ? '#4ade80' : '#14532d';
      ctx.beginPath();
      ctx.moveTo(-40, groundY);
      ctx.quadraticCurveTo(w * 0.28, groundY - 90, w * 0.65, groundY - 35);
      ctx.quadraticCurveTo(w * 0.88, groundY - 75, w + 40, groundY);
      ctx.fill();

      // Warm house in background for sunny_garden
      if (instr.environmentType === 'sunny_garden') {
        const hx = 40;
        const hy = groundY - 190;
        ctx.fillStyle = '#fef3c7';
        ctx.fillRect(hx, hy, 210, 190);
        ctx.fillStyle = '#b45309';
        ctx.beginPath();
        ctx.moveTo(hx - 18, hy);
        ctx.lineTo(hx + 105, hy - 65);
        ctx.lineTo(hx + 228, hy);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#78350f';
        ctx.fillRect(hx + 78, hy + 85, 52, 105);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(hx + 24, hy + 42, 40, 42);
      }

      // Swaying green trees
      const sway = Math.sin(t * 1.8) * 6;
      for (const tx of [w - 110, w - 210]) {
        ctx.fillStyle = '#78350f';
        ctx.fillRect(tx - 12, groundY - 125, 24, 125);
        ctx.fillStyle = instr.timeOfDay === 'day' ? '#16a34a' : '#14532d';
        ctx.beginPath();
        ctx.arc(tx + sway, groundY - 155, 62, 0, Math.PI * 2);
        ctx.arc(tx - 32 + sway, groundY - 125, 44, 0, Math.PI * 2);
        ctx.arc(tx + 34 + sway, groundY - 125, 44, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (instr.environmentType === 'mountain') {
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.moveTo(-40, groundY);
      ctx.lineTo(w * 0.35, groundY - 240);
      ctx.lineTo(w * 0.75, groundY);
      ctx.fill();
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(w * 0.35, groundY);
      ctx.lineTo(w * 0.75, groundY - 270);
      ctx.lineTo(w + 40, groundY);
      ctx.fill();
    } else {
      // village_street / house_interior / school / other
      const houseColor = instr.timeOfDay === 'day' ? '#fde68a' : '#1e293b';
      const roofColor = instr.timeOfDay === 'day' ? '#b45309' : '#334155';
      for (const hx of [40, 270, 500]) {
        const hy = groundY - 175;
        ctx.fillStyle = houseColor;
        ctx.fillRect(hx, hy, 175, 175);
        ctx.fillStyle = roofColor;
        ctx.beginPath();
        ctx.moveTo(hx - 12, hy);
        ctx.lineTo(hx + 87, hy - 48);
        ctx.lineTo(hx + 187, hy);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = instr.timeOfDay === 'day' ? '#78350f' : '#0f172a';
        ctx.fillRect(hx + 66, hy + 85, 42, 90);
      }
    }
    ctx.restore();

    // Ground
    const groundGrad = ctx.createLinearGradient(0, groundY, 0, h);
    if (instr.environmentType === 'sunny_garden' || instr.environmentType === 'forest') {
      groundGrad.addColorStop(0, instr.timeOfDay === 'day' ? '#22c55e' : '#14532d');
      groundGrad.addColorStop(1, instr.timeOfDay === 'day' ? '#15803d' : '#052e16');
    } else {
      groundGrad.addColorStop(0, instr.timeOfDay === 'day' ? '#d6b48c' : '#111827');
      groundGrad.addColorStop(1, instr.timeOfDay === 'day' ? '#a1805a' : '#030712');
    }
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, groundY, w, h - groundY);

    // Garden flowers during daytime
    if (instr.environmentType === 'sunny_garden' && instr.timeOfDay === 'day') {
      const flowerColors = ['#f43f5e', '#facc15', '#ec4899', '#a855f7'];
      for (let i = 0; i < 8; i++) {
        const fx = 65 + i * 88;
        const fy = groundY + 45 + (i % 3) * 32;
        ctx.fillStyle = flowerColors[i % flowerColors.length];
        ctx.beginPath();
        ctx.arc(fx, fy, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawProp(
    ctx: any,
    propName: string,
    x: number,
    y: number,
    progress: number,
    t: number
  ) {
    const p = propName.toLowerCase();
    if (p.includes('water_bowl') || p.includes('bowl')) {
      ctx.fillStyle = '#0ea5e9';
      ctx.beginPath();
      ctx.ellipse(x, y - 6, 30, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#bae6fd';
      ctx.beginPath();
      ctx.ellipse(x, y - 7, 22, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0369a1';
      ctx.beginPath();
      ctx.ellipse(x, y, 30, 12, 0, 0, Math.PI);
      ctx.fill();
    } else if (p.includes('wilted')) {
      // Soil mound + droopy wilted stem
      ctx.fillStyle = '#78350f';
      ctx.beginPath();
      ctx.ellipse(x, y + 6, 32, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#65a30d';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 16, y - 34, x + 28, y - 16);
      ctx.stroke();
      ctx.fillStyle = '#a16207';
      ctx.beginPath();
      ctx.ellipse(x + 30, y - 14, 10, 5, 0.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.includes('plant') || p.includes('sprout') || p.includes('tree')) {
      // Soil mound + growing green plant
      ctx.fillStyle = '#78350f';
      ctx.beginPath();
      ctx.ellipse(x, y + 6, 36, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      const growH = 38 + progress * 68;
      ctx.strokeStyle = '#16a34a';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y - growH);
      ctx.stroke();
      // Leaves
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.ellipse(x - 18, y - growH * 0.65, 18, 9, -0.5, 0, Math.PI * 2);
      ctx.ellipse(x + 18, y - growH * 0.78, 18, 9, 0.5, 0, Math.PI * 2);
      ctx.fill();
      // Blooming flower at top
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.arc(x, y - growH - 6, 10 + progress * 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(x, y - growH - 6, 5, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.includes('seed')) {
      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.ellipse(x, y, 7, 10, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(x - 2, y - 3, 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.includes('glowing_rock') || p.includes('rock')) {
      const pulse = 0.75 + 0.25 * Math.sin(t * 4);
      const aura = ctx.createRadialGradient(x, y - 24, 8, x, y - 24, 110 * pulse);
      aura.addColorStop(0, 'rgba(34, 211, 238, 0.85)');
      aura.addColorStop(0.45, 'rgba(168, 85, 247, 0.4)');
      aura.addColorStop(1, 'rgba(34, 211, 238, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(x, y - 24, 110 * pulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.moveTo(x - 26, y + 8);
      ctx.lineTo(x - 16, y - 42);
      ctx.lineTo(x + 8, y - 56);
      ctx.lineTo(x + 28, y - 18);
      ctx.lineTo(x + 22, y + 8);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (p.includes('oil_lamp') || p.includes('lamp')) {
      const flicker = 0.9 + 0.1 * Math.sin(t * 14);
      const grad = ctx.createRadialGradient(x, y - 8, 4, x, y - 8, 130 * flicker);
      grad.addColorStop(0, 'rgba(255, 220, 130, 0.85)');
      grad.addColorStop(0.35, 'rgba(255, 160, 50, 0.38)');
      grad.addColorStop(1, 'rgba(255, 120, 20, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y - 8, 130 * flicker, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#9c4221';
      ctx.beginPath();
      ctx.ellipse(x, y, 14, 7, 0, 0, Math.PI);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.ellipse(x + 6, y - 9, 4 * flicker, 9 * flicker, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawBird(
    ctx: any,
    opts: {
      x: number;
      y: number;
      facing: 1 | -1;
      wingPhase: number;
      isFlying: boolean;
      isDrinking: boolean;
      carryingSeed: boolean;
      mouthOpen: number;
      appearance: string;
    }
  ) {
    ctx.save();
    ctx.translate(opts.x, opts.y);
    ctx.scale(opts.facing * 1.4, 1.4);

    const isBrownWhite = !/blue|red|yellow/.test(opts.appearance.toLowerCase());
    const bodyColor = isBrownWhite ? '#8b5a2b' : '#2563eb';
    const bellyColor = '#f8fafc';

    // Head dip when drinking
    if (opts.isDrinking) {
      ctx.rotate(0.45);
    }

    // Body
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.ellipse(0, 0, 26, 17, -0.15, 0, Math.PI * 2);
    ctx.fill();

    // White belly patch
    ctx.fillStyle = bellyColor;
    ctx.beginPath();
    ctx.ellipse(2, 6, 18, 9, 0, 0, Math.PI);
    ctx.fill();

    // Tail
    ctx.fillStyle = '#5c3a21';
    ctx.beginPath();
    ctx.moveTo(-22, -2);
    ctx.lineTo(-42, -12);
    ctx.lineTo(-38, 4);
    ctx.closePath();
    ctx.fill();

    // Head
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.arc(20, -14, 13, 0, Math.PI * 2);
    ctx.fill();

    // White cheek
    ctx.fillStyle = bellyColor;
    ctx.beginPath();
    ctx.arc(23, -12, 6, 0, Math.PI * 2);
    ctx.fill();

    // Eye
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(25, -16, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Beak
    const beakGap = opts.mouthOpen * 5;
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(31, -16);
    ctx.lineTo(44, -13 - beakGap);
    ctx.lineTo(31, -11);
    ctx.closePath();
    ctx.fill();

    if (opts.carryingSeed) {
      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.ellipse(41, -10, 4, 6, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Animated Wing
    const wingY = opts.isFlying ? Math.sin(opts.wingPhase * 12) * 24 - 8 : -4;
    ctx.fillStyle = '#6b4226';
    ctx.beginPath();
    ctx.moveTo(-8, -4);
    ctx.quadraticCurveTo(2, wingY - 18, 12, -2);
    ctx.closePath();
    ctx.fill();

    // Legs when landed
    if (!opts.isFlying) {
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-4, 15);
      ctx.lineTo(-4, 28);
      ctx.moveTo(6, 15);
      ctx.lineTo(6, 28);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawRobot(
    ctx: any,
    opts: {
      x: number;
      y: number;
      facing: 1 | -1;
      walkPhase: number;
      isWalking: boolean;
      isDiscovering: boolean;
      mouthOpen: number;
      t: number;
    }
  ) {
    ctx.save();
    ctx.translate(opts.x, opts.y);
    ctx.scale(opts.facing * 1.25, 1.25);

    const bob = opts.isWalking ? Math.abs(Math.sin(opts.walkPhase * 2)) * 5 : Math.sin(opts.t * 2) * 1.5;
    ctx.translate(0, -bob);
    const legSwing = opts.isWalking ? Math.sin(opts.walkPhase) * 22 : 0;

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(0, 125 + bob, 38, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Legs
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 16;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-12, 50);
    ctx.lineTo(-14 - legSwing * 0.6, 118);
    ctx.moveTo(12, 50);
    ctx.lineTo(14 + legSwing * 0.6, 118);
    ctx.stroke();

    // Torso Chassis
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.roundRect(-34, -38, 68, 92, 14);
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Chest Energy Core
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-18, -14, 36, 26);
    ctx.fillStyle = '#22d3ee';
    ctx.beginPath();
    ctx.arc(0, -1, 8 + opts.mouthOpen * 3, 0, Math.PI * 2);
    ctx.fill();

    // Head
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.roundRect(-28, -96, 56, 48, 12);
    ctx.fill();
    ctx.stroke();

    // Antenna
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -96);
    ctx.lineTo(0, -120);
    ctx.stroke();
    ctx.fillStyle = Math.sin(opts.t * 6) > 0 ? '#22d3ee' : '#0284c7';
    ctx.beginPath();
    ctx.arc(0, -124, 6, 0, Math.PI * 2);
    ctx.fill();

    // Glowing Visor Eyes
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(-20, -84, 42, 20, 6);
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(-6, -74, 5, 0, Math.PI * 2);
    ctx.arc(10, -74, 5, 0, Math.PI * 2);
    ctx.fill();

    // Front Articulated Arm
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 12;
    ctx.beginPath();
    if (opts.isDiscovering) {
      ctx.moveTo(26, -24);
      ctx.lineTo(66, -12);
    } else {
      ctx.moveTo(26, -24);
      ctx.lineTo(36, 26);
    }
    ctx.stroke();

    ctx.restore();
  }

  private drawAnimal(
    ctx: any,
    rig: CharacterRigSpec,
    opts: {
      x: number;
      y: number;
      facing: 1 | -1;
      walkPhase: number;
      isWalking: boolean;
      t: number;
    }
  ) {
    ctx.save();
    ctx.translate(opts.x, opts.y);
    ctx.scale(opts.facing * 1.15, 1.15);
    const legSwing = opts.isWalking ? Math.sin(opts.walkPhase) * 14 : 0;

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 74, 42, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Legs
    ctx.strokeStyle = rig.shirtColor;
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-22, 22);
    ctx.lineTo(-24 - legSwing, 68);
    ctx.moveTo(22, 22);
    ctx.lineTo(24 + legSwing, 68);
    ctx.stroke();

    // Body
    ctx.fillStyle = rig.shirtColor;
    ctx.beginPath();
    ctx.ellipse(0, 12, 38, 22, 0, 0, Math.PI * 2);
    ctx.fill();

    // Head
    ctx.beginPath();
    ctx.arc(34, -8, 18, 0, Math.PI * 2);
    ctx.fill();

    // Ear & Eye
    ctx.fillStyle = rig.pantsColor;
    ctx.beginPath();
    ctx.ellipse(28, -24, 6, 12, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(40, -10, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Wagging tail
    ctx.strokeStyle = rig.shirtColor;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-36, 4);
    ctx.quadraticCurveTo(-52, -12 + Math.sin(opts.t * 8) * 8, -46, -24);
    ctx.stroke();

    ctx.restore();
  }

  private drawHuman(
    ctx: any,
    rig: CharacterRigSpec,
    opts: {
      x: number;
      y: number;
      facing: 1 | -1;
      walkPhase: number;
      isWalking: boolean;
      holdingProp: string | null;
      mouthOpen: number;
      blink: boolean;
      gesturePhase: number;
      t: number;
    }
  ) {
    ctx.save();
    ctx.translate(opts.x, opts.y);
    ctx.scale(rig.scale * opts.facing, rig.scale);

    const bob = opts.isWalking ? Math.abs(Math.sin(opts.walkPhase * 2)) * 5 : Math.sin(opts.t * 2) * 1.5;
    ctx.translate(0, -bob);

    const legSwing = opts.isWalking ? Math.sin(opts.walkPhase) * 24 : 0;
    const armSwing = opts.isWalking ? -Math.sin(opts.walkPhase) * 18 : Math.sin(opts.gesturePhase) * 10;

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 125 + bob, 32, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Legs
    ctx.strokeStyle = rig.pantsColor;
    ctx.lineWidth = 16;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-8, 52);
    ctx.lineTo(-10 - legSwing * 0.6, 118);
    ctx.moveTo(8, 52);
    ctx.lineTo(10 + legSwing * 0.6, 118);
    ctx.stroke();

    // Back arm
    ctx.strokeStyle = rig.shirtColor;
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(-16, -24);
    ctx.lineTo(-26 - armSwing * 0.5, 28);
    ctx.stroke();

    // Torso
    ctx.fillStyle = rig.shirtColor;
    ctx.beginPath();
    ctx.roundRect(-24, -34, 48, 92, 12);
    ctx.fill();

    // Neck & Head
    ctx.fillStyle = rig.skinColor;
    ctx.fillRect(-7, -48, 14, 16);
    ctx.beginPath();
    ctx.arc(0, -72, 26, 0, Math.PI * 2);
    ctx.fill();

    // Hair
    ctx.fillStyle = rig.hairColor;
    ctx.beginPath();
    ctx.arc(0, -78, 27, Math.PI, Math.PI * 2);
    ctx.fill();

    if (rig.hasBeard) {
      ctx.fillStyle = rig.hairColor;
      ctx.beginPath();
      ctx.arc(2, -62, 20, 0.15, Math.PI - 0.15);
      ctx.fill();
    }

    // Eye
    ctx.fillStyle = '#111827';
    if (opts.blink) {
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#111827';
      ctx.beginPath();
      ctx.moveTo(4, -76);
      ctx.lineTo(12, -76);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(9, -76, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Lip Sync Mouth
    const mouthH = 1.5 + opts.mouthOpen * 8.5;
    const mouthW = 5 + opts.mouthOpen * 3;
    ctx.fillStyle = opts.mouthOpen > 0.18 ? '#7f1d1d' : '#5c2b29';
    ctx.beginPath();
    ctx.ellipse(10, -61, mouthW, mouthH, 0, 0, Math.PI * 2);
    ctx.fill();

    // Front arm
    ctx.strokeStyle = rig.shirtColor;
    ctx.lineWidth = 13;
    ctx.beginPath();
    if (opts.holdingProp) {
      ctx.moveTo(16, -24);
      ctx.lineTo(42, 0);
      ctx.stroke();
      ctx.fillStyle = rig.skinColor;
      ctx.beginPath();
      ctx.arc(46, 0, 6, 0, Math.PI * 2);
      ctx.fill();
      this.drawProp(ctx, opts.holdingProp, 58, 2, 0.5, opts.t);
    } else {
      ctx.moveTo(16, -24);
      ctx.lineTo(24 + armSwing * 0.4, 24 - Math.abs(armSwing) * 0.5);
      ctx.stroke();
    }

    ctx.restore();
  }

  async renderAnimatedSceneClip(params: {
    sceneId: string;
    width: number;
    height: number;
    fps: number;
    durationSec: number;
  }): Promise<{ mediaAssetId: string }> {
    const scene = await this.prisma.scene.findUnique({
      where: { id: params.sceneId },
      include: {
        project: true,
        shots: { orderBy: { index: 'asc' } },
        dialogueLines: { orderBy: { index: 'asc' } },
      },
    });
    if (!scene) {
      throw new Error(`Scene ${params.sceneId} not found`);
    }

    const story = await this.prisma.story.findFirst({
      where: { projectId: scene.projectId },
      include: { characters: true },
    });

    const instr = this.parseSceneInstructions(scene);

    // Load validated background asset hash & audio hashes for strict cache isolation
    let bgAsset: { id: string; storagePath: string; sha256: string } | null = null;
    if (scene.primaryImageId) {
      const img = await this.prisma.mediaAsset.findUnique({ where: { id: scene.primaryImageId } });
      if (img && (await this.localStorage.exists(img.storagePath))) {
        bgAsset = { id: img.id, storagePath: img.storagePath, sha256: img.sha256 };
      }
    }

    const audioAssetIds = scene.dialogueLines
      .map((d) => d.audioAssetId)
      .filter((id): id is string => Boolean(id));
    const audioAssets = audioAssetIds.length
      ? await this.prisma.mediaAsset.findMany({ where: { id: { in: audioAssetIds } } })
      : [];

    const characters = story?.characters ?? [];
    const motionInputHash = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          rendererVersion: RENDERER_VERSION,
          projectId: scene.projectId,
          artStyle: scene.project.artStyle,
          storyRevision: story?.revision ?? 1,
          storyContentHash: crypto
            .createHash('sha256')
            .update(story?.rawContent ?? '')
            .digest('hex'),
          sceneId: scene.id,
          sceneRevision: scene.revision,
          instr,
          characterHashes: characters.map((c) => ({
            id: c.id,
            species: c.species,
            appearance: c.appearance,
            colorPalette: c.colorPalette,
          })),
          backgroundAssetHash: bgAsset?.sha256 ?? null,
          audioAssetHashes: audioAssets.map((a) => a.sha256).sort(),
          width: params.width,
          height: params.height,
          fps: params.fps,
          durationSec: params.durationSec,
        })
      )
      .digest('hex');

    const cached = await this.prisma.mediaAsset.findFirst({
      where: {
        projectId: scene.projectId,
        sceneId: scene.id,
        type: MediaAssetType.MOTION_CLIP,
        inputHash: motionInputHash,
        processingStatus: MediaProcessingStatus.READY,
      },
    });
    if (cached && (await this.localStorage.exists(cached.storagePath))) {
      await this.prisma.scene.update({
        where: { id: scene.id },
        data: { primaryMotionId: cached.id, motionStatus: 'ready', lastError: null },
      });
      return { mediaAssetId: cached.id };
    }

    let bgLoadedImage: Awaited<ReturnType<typeof loadImage>> | null = null;
    if (bgAsset) {
      try {
        const absBg = await this.localStorage.getAbsolutePath(bgAsset.storagePath);
        bgLoadedImage = await loadImage(absBg);
      } catch {
        bgLoadedImage = null;
      }
    }

    const rigMap = new Map<string, CharacterRigSpec>();
    for (const c of characters) {
      rigMap.set(c.id, this.buildCharacterRigSpec(c));
    }

    // Build list of entities ONLY explicitly present in this scene (never force unrelated characters)
    const renderEntities: Array<{ rig: CharacterRigSpec; instr: SceneEntityInstruction }> = [];
    for (const ent of instr.entities) {
      const matched = characters.find(
        (c) => c.name.toLowerCase() === ent.name.toLowerCase()
      );
      const rig = matched
        ? rigMap.get(matched.id)!
        : this.buildCharacterRigSpec({
            id: `${scene.projectId}-${ent.name}`,
            name: ent.name,
            species: ent.species,
            appearance: ent.appearance,
          });
      rig.species = ent.species;
      renderEntities.push({ rig, instr: ent });
    }

    // If instr.entities was empty, check scene.visibleCharIdsJson explicitly
    if (renderEntities.length === 0 && Array.isArray(scene.visibleCharIdsJson)) {
      for (const cid of scene.visibleCharIdsJson as string[]) {
        const c = characters.find((ch) => ch.id === cid);
        if (c) {
          const rig = rigMap.get(c.id)!;
          renderEntities.push({
            rig,
            instr: {
              name: c.name,
              species: rig.species,
              appearance: c.appearance,
              action: instr.actions[0] || 'idle',
              position: renderEntities.length === 0 ? 'left' : 'right',
            },
          });
        }
      }
    }

    // Extract real lip sync frames
    const totalFrames = Math.max(24, Math.round(params.durationSec * params.fps));
    const lipTimeline: Array<{ speakerId: string | null; mouthOpen: number }> = Array.from(
      { length: totalFrames },
      () => ({ speakerId: null, mouthOpen: 0 })
    );

    let cursorSec = 0;
    for (const dl of scene.dialogueLines) {
      if (dl.audioAssetId) {
        const audioAsset = await this.prisma.mediaAsset.findUnique({
          where: { id: dl.audioAssetId },
        });
        if (audioAsset && (await this.localStorage.exists(audioAsset.storagePath))) {
          const absAudio = await this.localStorage.getAbsolutePath(audioAsset.storagePath);
          const dur = dl.audioDurationSec > 0 ? dl.audioDurationSec : audioAsset.durationSeconds ?? 2;
          const syncFrames: LipSyncFrame[] = await this.lipSync.extractLipSyncFrames(
            absAudio,
            params.fps,
            dur
          );
          const startFrame = Math.floor(cursorSec * params.fps);
          for (let i = 0; i < syncFrames.length; i++) {
            const targetF = startFrame + i;
            if (targetF < totalFrames) {
              lipTimeline[targetF] = {
                speakerId: dl.speakerId,
                mouthOpen: syncFrames[i].mouthOpen,
              };
            }
          }
          cursorSec += dur + (dl.pauseDurationSec || 0.3);
        }
      }
    }

    const canvas = createCanvas(params.width, params.height);
    const ctx = canvas.getContext('2d');
    const tempMp4 = await this.localStorage.getTempPath(`rig-scene-${scene.index}.mp4`);
    const env = getEnv();

    const isRainy = instr.weather === 'rain';
    const raindrops = Array.from({ length: isRainy ? 110 : 0 }, (_, idx) => ({
      x: (idx * 73) % params.width,
      y: (idx * 137) % params.height,
      len: 18 + (idx % 16),
      speed: 620 + (idx % 240),
    }));

    await new Promise<void>((resolve, reject) => {
      const ff = spawn(
        env.FFMPEG_PATH,
        [
          '-y',
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgba',
          '-s',
          `${params.width}x${params.height}`,
          '-r',
          String(params.fps),
          '-i',
          'pipe:0',
          '-c:v',
          'libx264',
          '-preset',
          'fast',
          '-pix_fmt',
          'yuv420p',
          tempMp4,
        ],
        { stdio: ['pipe', 'ignore', 'pipe'] }
      );

      let stderrLog = '';
      ff.stderr.on('data', (chunk) => {
        stderrLog += chunk.toString();
      });
      ff.on('error', reject);
      ff.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg rig encode failed (${code}): ${stderrLog.slice(-300)}`));
      });

      const writeFrame = async () => {
        const groundY = params.height * 0.62;
        for (let f = 0; f < totalFrames; f++) {
          const t = f / params.fps;
          const progress = f / Math.max(1, totalFrames - 1);
          const camShiftX =
            scene.cameraMovement === 'pan_left'
              ? 30 * (1 - progress) - 15
              : scene.cameraMovement === 'pan_right'
              ? -30 * (1 - progress) + 15
              : Math.sin(t * 0.6) * 5;

          // Layer 1: Use validated background-only image asset when available, else procedural drawEnvironment
          if (bgLoadedImage) {
            const zoom = 1.06 + 0.04 * progress;
            const dw = params.width * zoom;
            const dh = params.height * zoom;
            const dx = (params.width - dw) / 2 + camShiftX * 0.5;
            const dy = (params.height - dh) / 2;
            ctx.drawImage(bgLoadedImage, dx, dy, dw, dh);
          } else {
            this.drawEnvironment(ctx, params.width, params.height, instr, camShiftX, t);
          }

          // Layer 2: Ground props (water_bowl, wilted_plant, growing_plant, glowing_rock, seed, oil_lamp)
          const groundProps = instr.props.filter((p) => !p.includes('carried'));
          for (let pIdx = 0; pIdx < groundProps.length; pIdx++) {
            const px =
              groundProps.length === 1
                ? params.width * 0.54 + camShiftX
                : params.width * (0.35 + (pIdx * 0.3) / Math.max(1, groundProps.length - 1)) +
                  camShiftX;
            const py = groundY + 145;
            this.drawProp(ctx, groundProps[pIdx], px, py, easeInOutCubic(progress), t);
          }

          // Layer 3: Independent Entity Action Timelines (NO global action merging!)
          const lip = lipTimeline[f] ?? { speakerId: null, mouthOpen: 0 };
          for (let eIdx = 0; eIdx < renderEntities.length; eIdx++) {
            const { rig, instr: ent } = renderEntities[eIdx];
            const startT = ent.startTimeSec ?? 0;
            const endT = ent.endTimeSec ?? params.durationSec;
            const localProgress =
              endT > startT ? easeInOutCubic((t - startT) / (endT - startT)) : easeInOutCubic(progress);

            const act = ent.action.toLowerCase();
            const isWalking = /walk|run|step|approach|bring|carry/.test(act);
            const isRunning = /run|dash/.test(act);
            const isFlying = /fly|flap|soar|leave|return|sky/.test(act);
            const isDrinking = /drink|sip/.test(act);
            const isDiscovering = /discover|reach|touch|inspect|point|plant|water/.test(act);

            const posToX = (pos?: string) =>
              pos === 'left'
                ? params.width * 0.26
                : pos === 'right'
                ? params.width * 0.74
                : params.width * 0.5;

            const startX = posToX(ent.startPosition ?? ent.position);
            const endX = ent.endPosition
              ? posToX(ent.endPosition)
              : isWalking && !isFlying
              ? startX + (ent.position === 'right' ? -90 : 90)
              : startX;

            const entX = startX + (endX - startX) * localProgress + camShiftX;
            const entMouth =
              !lip.speakerId || lip.speakerId === rig.id || eIdx === 0 ? lip.mouthOpen : 0;

            if (rig.species === 'BIRD') {
              const birdX = isFlying
                ? params.width * (ent.position === 'right' ? 0.85 - 0.55 * localProgress : 0.15 + 0.6 * localProgress)
                : entX;
              const birdY = isFlying
                ? params.height * 0.34 - Math.sin(localProgress * Math.PI) * 90
                : groundY + 118;
              this.drawBird(ctx, {
                x: birdX,
                y: birdY,
                facing: (endX < startX || ent.position === 'right') ? -1 : 1,
                wingPhase: t,
                isFlying,
                isDrinking,
                carryingSeed:
                  ent.targetObject?.includes('seed') ||
                  (instr.props.some((p) => p.includes('seed')) && /carry|return|bring/.test(act)),
                mouthOpen: entMouth,
                appearance: `${rig.name} ${ent.appearance}`,
              });
            } else if (rig.species === 'ROBOT') {
              this.drawRobot(ctx, {
                x: entX,
                y: groundY + 95,
                facing: endX < startX || ent.position === 'right' ? -1 : 1,
                walkPhase: t * (isRunning ? 9 : 5.5),
                isWalking,
                isDiscovering,
                mouthOpen: entMouth,
                t,
              });
            } else if (rig.species === 'ANIMAL') {
              this.drawAnimal(ctx, rig, {
                x: entX,
                y: groundY + 125,
                facing: endX < startX || ent.position === 'right' ? -1 : 1,
                walkPhase: t * (isRunning ? 9 : 6),
                isWalking,
                t,
              });
            } else {
              const carriedProp =
                ent.targetObject && /bring|carry|hold|water|plant/.test(act)
                  ? ent.targetObject
                  : /bring|carry|hold/.test(act) && instr.props.length > 0
                  ? instr.props[0]
                  : null;
              this.drawHuman(ctx, rig, {
                x: entX,
                y: groundY + 95,
                facing: endX < startX || ent.position === 'right' ? -1 : 1,
                walkPhase: t * (isRunning ? 9 : 6),
                isWalking,
                holdingProp: carriedProp,
                mouthOpen: entMouth,
                blink: (f + eIdx * 23) % 96 >= 92,
                gesturePhase: t * 4 + eIdx,
                t,
              });
            }
          }

          // Rain ONLY if weather === 'rain'
          if (isRainy) {
            ctx.strokeStyle = 'rgba(186, 230, 253, 0.35)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            for (const drop of raindrops) {
              const rx = (drop.x - t * 140 + params.width * 10) % params.width;
              const ry = (drop.y + t * drop.speed) % params.height;
              ctx.moveTo(rx, ry);
              ctx.lineTo(rx - 5, ry + drop.len);
            }
            ctx.stroke();
          }

          const rawBuf = Buffer.from(ctx.getImageData(0, 0, params.width, params.height).data);
          if (!ff.stdin.write(rawBuf)) {
            await new Promise<void>((res) => ff.stdin.once('drain', res));
          }
        }
        ff.stdin.end();
      };

      writeFrame().catch(reject);
    });

    const probed = await this.mediaService.probeMediaFile(tempMp4);
    const relPath = `projects/${scene.projectId}/motion/scene-${scene.index}-rig-${Date.now()}.mp4`;
    const stored = await this.localStorage.promoteTempFile({
      tempPath: tempMp4,
      relativePath: relPath,
    });

    const asset = await this.prisma.mediaAsset.create({
      data: {
        projectId: scene.projectId,
        chapterId: scene.chapterId,
        sceneId: scene.id,
        filename: `scene-${scene.index}-rig.mp4`,
        type: MediaAssetType.MOTION_CLIP,
        storageProvider: StorageProviderType.LOCAL_PRIVATE,
        storagePath: stored.storagePath,
        mimeType: 'video/mp4',
        fileSizeBytes: stored.fileSizeBytes,
        sha256: stored.sha256,
        inputHash: motionInputHash,
        dimensions: probed.dimensions ?? `${params.width}x${params.height}`,
        durationSeconds: probed.durationSeconds ?? params.durationSec,
        processingStatus: MediaProcessingStatus.READY,
        metadataJson: {
          engine: 'dynamic_story_2d_rig',
          environmentType: instr.environmentType,
          timeOfDay: instr.timeOfDay,
          weather: instr.weather,
          entityCount: renderEntities.length,
          props: instr.props,
          fps: params.fps,
        } as Prisma.InputJsonValue,
      },
    });

    await this.prisma.scene.update({
      where: { id: scene.id },
      data: {
        primaryMotionId: asset.id,
        motionStatus: 'ready',
        lastError: null,
      },
    });

    this.logger.log(
      `Rendered dynamic 2D rig clip for scene ${scene.index} [${instr.environmentType}/${instr.timeOfDay}/${instr.weather}] (${probed.durationSeconds?.toFixed(2)}s, ${stored.fileSizeBytes}B)`
    );
    return { mediaAssetId: asset.id };
  }
}
