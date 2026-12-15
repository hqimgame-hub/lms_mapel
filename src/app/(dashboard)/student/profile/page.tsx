import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import ProfileForm from "./ProfileForm";

export default async function StudentProfilePage() {
    const session = await auth();

    if (!session?.user?.id || session.user.role !== 'STUDENT') {
        redirect('/login');
    }

    const user = await prisma.user.findUnique({
        where: { id: session.user.id },
        select: {
            name: true,
            username: true,
            email: true,
        },
    });

    if (!user) {
        redirect('/login');
    }

    return (
        <ProfileForm
            userEmail={user.email}
            userName={user.name}
            userNisn={user.username}
        />
    );
}
