import React from 'react';
import logoFull from '../../assets/logo-full.png';

/* ==========================================================================
   KHUNG TRANG ĐĂNG NHẬP / ĐĂNG KÝ (DẠNG THẺ TẬP TRUNG - MODERN CARD)
   --------------------------------------------------------------------------
   Bố cục dạng thẻ trung tâm (Clean Floating Card) theo phong cách hiện đại:
     - Nền ngoài sáng nhẹ, tối giản.
     - Thẻ bo góc 2xl; ô nhập và nút bo góc xl.
     - Tiêu đề, biểu mẫu bên dưới.
     - Chân trang (liên kết chuyển hướng) nằm tinh tế bên dưới thẻ.
   ========================================================================== */

interface AuthShellProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  showSocial?: boolean;
  socialDividerText?: string;
}



export const AuthShell: React.FC<AuthShellProps> = ({
  title,
  subtitle,
  children,
  footer,
}) => {

  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center bg-[#f8fafc] px-4 py-12 sm:px-6">
      {/* Thẻ đăng nhập trung tâm */}
      <div className="w-full max-w-[440px] rounded-2xl border border-slate-200/90 bg-white p-7 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.06),0_1px_3px_rgba(0,0,0,0.04)] sm:p-9 animate-fade-in">
        {/* Logo full ở đầu thẻ */}
        <div className="mb-6 flex items-center justify-center">
          <img
            src={logoFull}
            alt="LightHuman"
            className="h-12 w-auto object-contain select-none"
            draggable={false}
          />
        </div>

        {/* Tiêu đề & phụ đề */}
        <h1 className="text-center text-[22px] font-bold tracking-tight text-slate-900 sm:text-[24px]">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1.5 text-center text-[13.5px] leading-relaxed text-slate-500">
            {subtitle}
          </p>
        )}

        {/* Nội dung biểu mẫu chính */}
        <div className="mt-6">{children}</div>
      </div>

      {/* Liên kết dưới chân thẻ */}
      {footer && <div className="mt-6 text-center text-[13.5px] text-slate-600">{footer}</div>}
    </main>
  );
};

/** Kiểu ô nhập dùng chung cho hai trang xác thực — viền mỏng, bo góc xl */
export const authInputClass =
  'h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-[14px] text-slate-900 shadow-2xs ' +
  'placeholder:text-slate-400 transition ' +
  'focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 disabled:bg-slate-50 disabled:cursor-not-allowed';

export const authSelectClass =
  'h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-[14px] text-slate-900 shadow-2xs ' +
  'transition appearance-none cursor-pointer ' +
  'focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 disabled:bg-slate-50 disabled:cursor-not-allowed';

export const authLabelClass = 'mb-1.5 block text-[13px] font-medium text-slate-800';

export const authButtonClass =
  'flex h-11 w-full cursor-pointer items-center justify-center rounded-xl bg-[#111827] text-[14px] font-medium ' +
  'text-white shadow-xs transition hover:bg-black active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50';

export default AuthShell;
