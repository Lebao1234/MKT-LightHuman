import React from 'react';
import { useLocation } from 'react-router-dom';
import { AlertTriangle, Home, RotateCw } from 'lucide-react';

/**
 * Lưới an toàn cho mọi trang.
 *
 * Không có nó, một lỗi render (hoặc một chunk lazy không tải được — ví dụ trang
 * import một file đã bị xoá, hay người dùng giữ tab mở qua một lần deploy nên
 * tên chunk cũ không còn) làm React gỡ cả cây và người dùng chỉ thấy màn hình
 * đen, không biết bấm gì tiếp. Ở đây ta giữ lại một thông báo tiếng Việt kèm
 * hai lối thoát: tải lại trang hoặc về trang chủ.
 *
 * Boundary được gắn `key` theo đường dẫn nên chuyển sang trang khác là tự xoá
 * trạng thái lỗi — một trang hỏng không khoá luôn cả ứng dụng.
 */

const isChunkLoadError = (error: Error) =>
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk .* failed/i
    .test(error.message);

interface State {
  error: Error | null;
}

class Boundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const chunk = isChunkLoadError(error);

    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas p-4" role="alert">
        <div className="w-full max-w-md rounded-card border border-line bg-surface p-6 text-center shadow-card">
          <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-brand-text">
            <AlertTriangle className="h-5 w-5" aria-hidden />
          </div>
          <h1 className="text-lg font-semibold text-fg">
            {chunk ? 'Không tải được trang này' : 'Trang gặp sự cố'}
          </h1>
          <p className="mt-2 text-sm text-fg-muted">
            {chunk
              ? 'Có thể hệ thống vừa được cập nhật hoặc mạng bị gián đoạn. Hãy tải lại trang để lấy phiên bản mới nhất.'
              : 'Đã xảy ra lỗi khi hiển thị trang. Dữ liệu của bạn không bị ảnh hưởng — hãy thử tải lại hoặc quay về trang chủ.'}
          </p>
          {import.meta.env.DEV && (
            <pre className="mt-4 max-h-32 overflow-auto rounded-control bg-surface-alt p-3 text-left text-xs text-fg-muted">
              {error.message}
            </pre>
          )}
          <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-control bg-brand px-4 text-sm font-medium text-white transition hover:bg-brand-hover active:scale-[0.98]"
            >
              <RotateCw className="h-4 w-4" aria-hidden />
              Tải lại trang
            </button>
            <a
              href="/"
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-control border border-line bg-surface px-4 text-sm font-medium text-fg-body transition hover:border-line-strong hover:bg-surface-alt hover:text-fg"
            >
              <Home className="h-4 w-4" aria-hidden />
              Về trang chủ
            </a>
          </div>
        </div>
      </div>
    );
  }
}

export const ErrorBoundary: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pathname } = useLocation();
  return <Boundary key={pathname}>{children}</Boundary>;
};
