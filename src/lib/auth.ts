import type { NextAuthOptions } from "next-auth"
import CredentialsProvider from "next-auth/providers/credentials"
import bcrypt from "bcryptjs"
import { Client } from "pg"

async function findUserByEmail(email: string) {
  const pg = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  })
  try {
    await pg.connect()
    const result = await pg.query(
      `SELECT u.id, u.email, u.password, u.name, u.rank, u.first_name, u.last_name, u.status, u."unitId", u.photo_url,
              r.name as role_name
       FROM users u
       JOIN roles r ON r.id = u."roleId"
       WHERE u.email = $1`,
      [email]
    )
    return result.rows[0] || null
  } catch (dbError) {
    console.error("[auth] findUserByEmail failed:", dbError)
    throw dbError
  } finally {
    await pg.end()
  }
}

const MAX_LOGIN_ATTEMPTS = 5
const LOGIN_WINDOW_MS = 15 * 60 * 1000
type LoginAttempt = { count: number; resetAt: number }
const loginAttempts = new Map<string, LoginAttempt>()

function isRateLimited(key: string) {
  const entry = loginAttempts.get(key)
  if (!entry) return false
  if (Date.now() >= entry.resetAt) {
    loginAttempts.delete(key)
    return false
  }
  return entry.count >= MAX_LOGIN_ATTEMPTS
}

function recordLoginFailure(key: string) {
  const now = Date.now()
  const entry = loginAttempts.get(key)
  if (!entry || now >= entry.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS })
  } else {
    entry.count += 1
  }
  // กันหน่วยความจำโต: ล้างรายการที่หมดอายุเมื่อมีมากเกินไป
  if (loginAttempts.size > 5000) {
    for (const [k, v] of loginAttempts) {
      if (now >= v.resetAt) loginAttempts.delete(k)
    }
    if (loginAttempts.size > 10000) loginAttempts.clear()
  }
}

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null
        }

        try {
          const email = credentials.email.trim().toLowerCase()

          if (isRateLimited(email)) {
            console.warn("[auth] too many login attempts:", email)
            return null
          }

          const user = await findUserByEmail(email)

          if (!user || user.status !== "ACTIVE") {
            recordLoginFailure(email)
            return null
          }

          const isPasswordValid = await bcrypt.compare(credentials.password, user.password)

          if (!isPasswordValid) {
            recordLoginFailure(email)
            return null
          }

          loginAttempts.delete(email)

          return {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role_name,
            unitId: user.unitId,
            rank: user.rank,
            firstName: user.first_name,
            lastName: user.last_name,
            photoUrl: user.photo_url,
          }
        } catch (authError) {
          console.error("[auth] authorize failed:", authError)
          return null
        }
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id
        token.role = user.role
        token.unitId = user.unitId
        token.rank = user.rank
        token.firstName = user.firstName
        token.lastName = user.lastName
        token.photoUrl = (user as any).photoUrl
      }
      return token
    },
    async session({ session, token }) {
      if (token && session.user) {
        session.user.id = token.id as string
        session.user.role = token.role as string
        session.user.unitId = token.unitId as string | undefined
        session.user.rank = token.rank as string | undefined
        session.user.firstName = token.firstName as string | undefined
        session.user.lastName = token.lastName as string | undefined
        ;(session.user as any).photoUrl = token.photoUrl as string | undefined
      }
      return session
    },
  },
  pages: {
    signIn: "/login",
  },
  session: {
    strategy: "jwt",
    maxAge: 8 * 60 * 60,
  },
  secret: process.env.NEXTAUTH_SECRET,
}
