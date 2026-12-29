import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../config/crypto.util';
import { getEnv } from '../config/env.config';

async function main() {
  const env = getEnv();
  const password = process.env.OWNER_PASSWORD;
  if (!password || password.length < 8) {
    throw new Error('OWNER_PASSWORD env variable must be set (min 8 characters) to provision owner.');
  }

  const prisma = new PrismaClient();
  await prisma.$connect();

  try {
    const email = env.OWNER_EMAIL.trim().toLowerCase();
    const passwordHash = hashPassword(password);

    const existing = await prisma.user.findUnique({ where: { email } });
    const user = existing
      ? await prisma.user.update({
          where: { email },
          data: { passwordHash, isActive: true },
        })
      : await prisma.user.create({
          data: {
            email,
            name: 'Studio Owner',
            passwordHash,
            role: 'OWNER',
            isActive: true,
          },
        });

    console.log(`Owner account provisioned: ${user.email} (id: ${user.id})`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
