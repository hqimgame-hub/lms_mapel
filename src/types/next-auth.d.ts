import NextAuth, { DefaultSession } from "next-auth"

declare module "next-auth" {
    /**
     * Returned by `useSession`, `getSession` and received as a prop on the `SessionProvider` React Context
     */
    interface User {
        id: string
        role: string
        username?: string | null
    }

    interface Session {
        user: {
            id: string
            role: string
            username?: string | null
        } & DefaultSession["user"]
    }

    interface JWT {
        id: string
        role: string
        username?: string | null
    }
}

declare module "@auth/core/adapters" {
    interface AdapterUser {
        id: string
        role: string
        username?: string | null
    }
}
