import { execFile } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  decryptSecretJson,
  encryptSecretJson,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from '../config/crypto.util';
import { LocalStorageProvider } from '../storage/local-storage.provider';
import { VoiceEngineService } from '../generation/voice-engine.service';

const execFileAsync = promisify(execFile);

describe('CineScript AI 2.0 Core Safety & Media Tests', () => {
  const testHexKey = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  describe('Security & Credential Encryption', () => {
    it('hashes and verifies owner passwords using scrypt', () => {
      const hash = hashPassword('SuperSecretOwner!123');
      expect(hash.startsWith('scrypt$')).toBe(true);
      expect(verifyPassword('SuperSecretOwner!123', hash)).toBe(true);
      expect(verifyPassword('WrongPassword', hash)).toBe(false);
    });

    it('encrypts and decrypts provider credentials with AES-256-GCM', () => {
      const cipher = encryptSecretJson({ apiKey: 'gemini-test-secret' }, testHexKey);
      expect(cipher).not.toContain('gemini-test-secret');
      const plain = decryptSecretJson<{ apiKey: string }>(cipher, testHexKey);
      expect(plain.apiKey).toBe('gemini-test-secret');
    });

    it('produces deterministic HMAC session token hashes', () => {
      const h1 = hashSessionToken('tok123', 'session-secret-key-123456');
      const h2 = hashSessionToken('tok123', 'session-secret-key-123456');
      expect(h1).toBe(h2);
      expect(h1).not.toBe('tok123');
    });
  });

  describe('Local Storage Path Traversal Protection', () => {
    it('rejects path traversal attempts', () => {
      process.env.LOCAL_STORAGE_ROOT = path.join(os.tmpdir(), 'cinescript-test-ws');
      process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/test';
      process.env.APP_ENCRYPTION_KEY = testHexKey;
      process.env.SESSION_SECRET = 'test-session-secret-123456';

      const storage = new LocalStorageProvider();
      expect(() => storage.resolveSafePath('../../etc/passwd')).toThrow();
      expect(() => storage.resolveSafePath('..\\..\\Windows\\System32')).toThrow();
      expect(storage.resolveSafePath('projects/123/render.mp4')).toContain('projects');
    });
  });

  describe('Multilingual Voice Validation (Story A Urdu vs Story B English)', () => {
    const voiceEngine = new VoiceEngineService(
      {} as any,
      {} as any,
      {} as any
    );

    it('selects distinct Urdu and English voices', () => {
      const urVoice = voiceEngine.selectEdgeVoice('ur', 0);
      const enVoice = voiceEngine.selectEdgeVoice('en', 0);
      expect(urVoice).toContain('ur-PK');
      expect(enVoice).toContain('en-');
    });

    it('detects accidental Devanagari script in Urdu dialogue', () => {
      expect(voiceEngine.containsDevanagari('جنگل میں ایک شیر رہتا تھا')).toBe(false);
      expect(voiceEngine.containsDevanagari('जंगल में एक शेर रहता था')).toBe(true);
    });

    it('computes stable voice cache keys', () => {
      const k1 = voiceEngine.computeVoiceCacheKey({
        provider: 'edge_tts',
        model: 'edge-neural',
        voice: 'ur-PK-AsadNeural',
        ttsText: '  سلام   دنیا ',
        language: 'ur',
      });
      const k2 = voiceEngine.computeVoiceCacheKey({
        provider: 'edge_tts',
        model: 'edge-neural',
        voice: 'ur-PK-AsadNeural',
        ttsText: 'سلام دنیا',
        language: 'ur',
      });
      expect(k1).toBe(k2);
    });
  });

  describe('FFmpeg & FFprobe 60-Second Isolated Media Verification', () => {
    it('renders and verifies a 60s H.264/AAC MP4 with FFprobe', async () => {
      const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cs-ffmpeg-test-'));
      const outMp4 = path.join(tmpDir, 'test-60s.mp4');
      try {
        await execFileAsync(
          'ffmpeg',
          [
            '-y',
            '-f',
            'lavfi',
            '-i',
            'color=c=0x101215:s=720x1280:r=24:d=60',
            '-f',
            'lavfi',
            '-i',
            'sine=frequency=440:sample_rate=44100:duration=60',
            '-c:v',
            'libx264',
            '-preset',
            'ultrafast',
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            'aac',
            '-shortest',
            outMp4,
          ],
          { timeout: 60_000 }
        );

        const { stdout } = await execFileAsync(
          'ffprobe',
          ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', outMp4],
          { timeout: 15_000 }
        );
        const probe = JSON.parse(stdout) as {
          format?: { duration?: string };
          streams?: Array<{ codec_type?: string; codec_name?: string; width?: number; height?: number }>;
        };
        const duration = Number(probe.format?.duration ?? 0);
        const vStream = probe.streams?.find((s) => s.codec_type === 'video');
        const aStream = probe.streams?.find((s) => s.codec_type === 'audio');

        expect(duration).toBeGreaterThanOrEqual(59.5);
        expect(duration).toBeLessThanOrEqual(60.5);
        expect(vStream?.codec_name).toBe('h264');
        expect(vStream?.width).toBe(720);
        expect(vStream?.height).toBe(1280);
        expect(aStream?.codec_name).toBe('aac');
      } finally {
        await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
      }
    }, 60_000);
  });
});
