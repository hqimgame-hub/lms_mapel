import { auth } from '@/auth';
import { redirect } from 'next/navigation';
import { getMyAiSetting } from '@/actions/ai-settings';
import { AiSettingsForm } from '@/components/teacher/AiSettingsForm';
import { Sparkles } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function TeacherAiSettingsPage() {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'TEACHER') {
        redirect('/dashboard');
    }

    const setting = await getMyAiSetting();

    return (
        <div className="max-w-5xl mx-auto space-y-6 pb-10">
            <div className="bg-white dark:bg-slate-900 p-6 md:p-8 rounded-[2rem] border border-slate-100 dark:border-slate-800 shadow-sm">
                <div className="flex items-start gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-lg shadow-indigo-500/20">
                        <Sparkles size={24} />
                    </div>
                    <div>
                        <h1 className="text-2xl md:text-3xl font-black text-slate-800 dark:text-white tracking-tight">
                            Asisten Penilaian AI
                        </h1>
                        <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-1 max-w-2xl leading-relaxed">
                            AI berfungsi sebagai <strong>asisten penilaian awal</strong> untuk membantu mempercepat pemeriksaan berdasarkan <strong>Rubrik &amp; Kunci Jawaban</strong> menggunakan API Key pribadi Anda. <strong>Keputusan, penyesuaian, dan penilaian akhir sepenuhnya berada di tangan guru.</strong>
                        </p>
                    </div>
                </div>
            </div>

            <AiSettingsForm initialSetting={setting} />
        </div>
    );
}
