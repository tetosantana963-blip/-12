import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

interface LazyViewErrorBoundaryProps {
  children: React.ReactNode;
  fallbackLabel?: string;
}

interface LazyViewErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class LazyViewErrorBoundary extends React.Component<
  LazyViewErrorBoundaryProps,
  LazyViewErrorBoundaryState
> {
  constructor(props: LazyViewErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): LazyViewErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'تعذر تحميل الوحدة البرمجية المطلوبة.',
    };
  }

  handleRetry = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="bg-white border border-stone-200 rounded-md p-8 text-center space-y-4 max-w-xl mx-auto my-6">
          <AlertCircle className="w-8 h-8 text-[#78350F] mx-auto" />
          <div className="space-y-1.5">
            <h3 className="font-academic text-lg font-bold text-[#1C1917]">
              {this.props.fallbackLabel || 'تعذر تحميل هذه الوحدة حالياً'}
            </h3>
            <p className="text-xs text-stone-600 leading-relaxed">
              قد يكون الخادم أعيد تشغيله أو انقطع الاتصال مؤقتاً أثناء جلب الملف البرمجي. اضغط «إعادة المحاولة» لاستئناف العمل دون فقدان بياناتك.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#1E3A8A] rounded hover:bg-[#172554] transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>إعادة المحاولة</span>
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-stone-700 bg-[#FBF9F5] border border-stone-300 rounded hover:bg-stone-100 transition-colors cursor-pointer"
            >
              <span>تحديث الصفحة</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
