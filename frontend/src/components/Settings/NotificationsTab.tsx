import React from 'react';
import { EmailPreferencesCard } from './EmailPreferencesCard';

/**
 * Tab Thông báo. Hai công tắc cũ ("Khi được nhắc tên", "Nhắc lịch hẹn") đã bỏ: chúng
 * chỉ là trạng thái trong bộ nhớ, không tác động gì tới việc gửi thông báo. Các
 * điều khiển thật: thông báo qua email (EmailPreferencesCard, lưu trên server) và
 * thông báo đẩy theo thiết bị (PushNotificationCard, đặt ở SettingsPage).
 */
export const NotificationsTab: React.FC = () => <EmailPreferencesCard />;
