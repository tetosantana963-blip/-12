import React from 'react';
import type { User } from 'firebase/auth';
import { LogOut, LogIn } from 'lucide-react';

export type WorkspaceTab = 'studio' | 'search' | 'sources' | 'codelab' | 'portals';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  user: User | null;
  onSignIn: () => void;
  onSignOut: () => void;
  authLoading: boolean;
}

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'studio', label: 'استوديو التأليف' },
  { id: 'search', label: 'البحث الأكاديمي' },
  { id: 'sources', label: 'خزانة المصادر' },
  { id: 'codelab', label: 'مختبر الأكواد' },
  { id: 'portals', label: 'بوابة القواعد' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  user,
  onSignIn,
  onSignOut,
  authLoading,
}) => {
  return (
    <header className="no-print sticky top-0 z-30 bg-[#FBF9F5]/95 backdrop-blur-sm border-b border-stone-200">
      <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('studio')}
          className="font-academic text-2xl font-bold tracking-tight text-[#1C1917] whitespace-nowrap shrink-0 hover:text-[#1E3A8A] transition-colors cursor-pointer"
        >
          مشكاة المعرفة
        </button>

        {/* Zone 2: 5 Concise Single-Line Nav Links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium" aria-label="التنقل الرئيسي">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'border-[#1E3A8A] text-[#1E3A8A] font-semibold'
                    : 'border-transparent text-stone-600 hover:text-stone-900 hover:border-stone-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          {user ? (
            <button
              type="button"
              onClick={onSignOut}
              disabled={authLoading}
              title={`تسجيل الخروج (${user.email || user.displayName || ''})`}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-stone-800 bg-white border border-stone-300 rounded-md hover:bg-stone-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="max-w-[140px] truncate">{user.displayName || 'الباحث'}</span>
              <LogOut className="w-3.5 h-3.5 text-stone-500" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={authLoading}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#172554] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>{authLoading ? 'جارٍ الاتصال...' : 'دخول الباحثين (Google)'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Mobile Nav Row */}
      <nav className="md:hidden flex items-center gap-4 px-4 pb-2 overflow-x-auto border-t border-stone-100 text-xs">
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`py-2 whitespace-nowrap shrink-0 border-b-2 ${
                isActive ? 'border-[#1E3A8A] text-[#1E3A8A] font-semibold' : 'border-transparent text-stone-600'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
};
