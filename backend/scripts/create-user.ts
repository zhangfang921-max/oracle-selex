/**
 * Manual account creation (admin issues accounts; no open registration).
 * Usage:  npx tsx scripts/create-user.ts <username> <email> <password> [role]
 */
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

async function main() {
  const [username, email, password, roleArg] = process.argv.slice(2)
  if (!username || !email || !password) {
    console.error('Usage: npx tsx scripts/create-user.ts <username> <email> <password> [role]')
    process.exit(1)
  }
  const role = roleArg === 'admin' ? 'admin' : 'member'

  const passwordHash = await bcrypt.hash(password, 10)
  const user = await prisma.user.create({
    data: { username, email, passwordHash, role },
  })

  console.log(`Created user: ${user.username} <${user.email}> role=${user.role} id=${user.id}`)
}

main()
  .catch((e) => {
    console.error('Failed to create user:', e.message)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
