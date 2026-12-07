import React, { useState } from 'react';
import { BookOpen, Search, FileUp, Code2, ShieldCheck, ArrowLeft } from 'lucide-react';

interface AuthLandingProps {
  onSignIn: () => void;
  authLoading: boolean;
  authError: string | null;
}

export const AuthLanding: React.FC<AuthLandingProps> = ({ onSignIn, authLoading, authError }) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [crestImgFailed, setCrestImgFailed] = useState(false);

  return (
    <main className="max-w-[1440px] mx-auto px-6 py-10 lg:py-14 space-y-14">
      {/* Editorial 2-Column Hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch border-b border-stone-200 pb-12">
        <div className="lg:col-span-7 flex flex-col justify-between space-y-8">
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              {!crestImgFailed ? (
                <img
                  src="/src/assets/images/scholarly_cover_crest_1794763858398.jpg"
                  alt="شعار مشكاة المعرفة الأكاديمي"
                  referrerPolicy="no-referrer"
                  onError={() => setCrestImgFailed(true)}
                  className="w-11 h-11 rounded object-cover border border-stone-200"
                />
              ) : (
                <div className="w-11 h-11 rounded bg-[#EBE6DF] border border-stone-300 flex items-center justify-center">
                  <BookOpen className="w-5 h-5 text-[#1E3A8A]" />
                </div>
              )}
              <div className="text-xs text-stone-500 flex items-center gap-2">
                <span>النشر الأكاديمي المحكّم</span>
                <span aria-hidden="true">·</span>
                <span>اللغة العربية الرصينة</span>
                <span aria-hidden="true">·</span>
                <span>٢٥٠+ صفحة موثقة</span>
              </div>
            </div>

            <h1 className="font-academic text-4xl lg:text-5xl font-bold text-[#1C1917] leading-[1.35] text-balance max-w-2xl">
              منصة التأليف العلمي والأبحاث الأكاديمية الموثقة بالحواشي السفلية
            </h1>

            <p className="text-base lg:text-lg text-stone-600 leading-relaxed max-w-2xl">
              بيئة عمل بحثية متخصصة لإعداد الكتب والأطروحات العلمية الممتدة حتى مئتين وخمسين صفحة فأكثر،
              مع التوثيق المرجعي المرقّم أسفل كل صفحة، والربط المباشر بقواعد البيانات العالمية، وتحليل المصادر المرفوعة، وتدقيق الأكواد العلمية واللغة العربية الفصحى.
            </p>
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={onSignIn}
                disabled={authLoading}
                className="inline-flex items-center gap-3 px-6 py-3 bg-[#1E3A8A] text-white text-sm font-semibold rounded-md hover:bg-[#172554] transition-colors cursor-pointer disabled:opacity-60"
              >
                <span>{authLoading ? 'جارٍ تسجيل الدخول...' : 'ابدأ التأليف والبحث بحساب Google'}</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
              <span className="text-xs text-stone-500">
                يتم حفظ مخطوطاتك ومصادرك ومراجعاتك بأمان تام في حسابك البحثي.
              </span>
            </div>

            {authError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                {authError}
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-5">
          {!heroImgFailed ? (
            <div className="h-full min-h-[320px] rounded-md overflow-hidden border border-stone-200 bg-[#EBE6DF]">
              <img
                src="/src/assets/images/academic_archive_hero_1794763858224.jpg"
                alt="مكتب بحث أكاديمي ومخطوطات علمية"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full object-cover"
              />
            </div>
          ) : (
            <div className="h-full min-h-[320px] rounded-md border border-stone-200 bg-[#F7F4EE] flex flex-col items-center justify-center p-8 text-center">
              <BookOpen className="w-10 h-10 text-[#1E3A8A] mb-3" />
              <p className="font-academic text-xl font-bold text-stone-800">مشكاة المعرفة</p>
              <p className="text-sm text-stone-500 mt-1">أرشيف البحث والتأليف العلمي المحكم</p>
            </div>
          )}
        </div>
      </section>

      {/* Core Capabilities Row */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
        <div className="space-y-2 border-t border-stone-300 pt-4">
          <div className="flex items-center gap-2 text-[#1E3A8A]">
            <BookOpen className="w-4 h-4" />
            <h2 className="text-sm font-bold text-stone-900">تأليف ٢٥٠+ صفحة بحواشي كل صفحة</h2>
          </div>
          <p className="text-sm text-stone-600 leading-relaxed">
            هيكلة الفصول والمباحث والصفحات بخط Amiri الأكاديمي، مع ترقيم الحواشي العربية أسفل كل صفحة وربطها التلقائي بالمراجع الحقيقية.
          </p>
        </div>

        <div className="space-y-2 border-t border-stone-300 pt-4">
          <div className="flex items-center gap-2 text-[#1E3A8A]">
            <Search className="w-4 h-4" />
            <h2 className="text-sm font-bold text-stone-900">محرك البحث الأكاديمي الموحد</h2>
          </div>
          <p className="text-sm text-stone-600 leading-relaxed">
            بحث حقيقي في EKB، ScienceDirect، ResearchGate، Google Scholar، OpenAlex، وCrossref مع ملخصات تحليلية وربط فوري بالمخطوط.
          </p>
        </div>

        <div className="space-y-2 border-t border-stone-300 pt-4">
          <div className="flex items-center gap-2 text-[#1E3A8A]">
            <FileUp className="w-4 h-4" />
            <h2 className="text-sm font-bold text-stone-900">تحليل ملفات PDF وDOCX كمراجع</h2>
          </div>
          <p className="text-sm text-stone-600 leading-relaxed">
            رفع الكتب والأبحاث لاستخلاص البيانات الببليوغرافية والاقتباسات الحرفية مع تتبع أرقام الصفحات وإدراجها كشواهد موثقة.
          </p>
        </div>

        <div className="space-y-2 border-t border-stone-300 pt-4">
          <div className="flex items-center gap-2 text-[#1E3A8A]">
            <ShieldCheck className="w-4 h-4" />
            <Code2 className="w-4 h-4" />
            <h2 className="text-sm font-bold text-stone-900">فحص الأصالة واللغة والأكواد العلمية</h2>
          </div>
          <p className="text-sm text-stone-600 leading-relaxed">
            تدقيق إملائي ونحوي، كشف الادعاءات غير الموثقة، تقييم الأصالة البشرية، ومختبر متخصص لتصحيح أكواد Python وR وMATLAB وLaTeX.
          </p>
        </div>
      </section>
    </main>
  );
};
