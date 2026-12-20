import React from 'react';
import { isManagerRole, isViewerRole } from '../../constants/roles';
import { useAuth } from '../../context/AuthContext';
import type { AssetScope } from '../../hooks/useResourceAssets';

/**
 * "Của tôi / Cả team" cho kho tài nguyên. Chỉ hiện với quản lý (admin, trưởng
 * nhóm) — những người có quyền sửa / xoá tài nguyên của người khác — và Ban
 * lãnh đạo (chỉ xem kho cả team).
 */
export const AssetScopeToggle: React.FC<{ scope: AssetScope; onChange: (s: AssetScope) => void }> = ({ scope, onChange }) => {
  const { user } = useAuth();
  if (!isManagerRole(user?.role) && !isViewerRole(user?.role)) return null;

  const options: { value: AssetScope; label: string }[] = [
    { value: 'mine', label: 'Của tôi' },
    { value: 'team', label: 'Cả team' },
  ];

  return (
    <div className="inline-flex h-9 items-stretch rounded-control border border-line bg-raised p-0.5" role="group" aria-label="Phạm vi kho">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={scope === o.value}
          onClick={() => onChange(o.value)}
          className={`cursor-pointer whitespace-nowrap rounded-[6px] px-2.5 text-xs transition ${
            scope === o.value ? 'bg-surface font-medium text-fg shadow-xs' : 'text-fg-subtle hover:bg-surface/60 hover:text-fg'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
};
