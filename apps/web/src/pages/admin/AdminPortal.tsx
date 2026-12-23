import { Outlet } from 'react-router-dom';
import {
  Banknote,
  Bike,
  BookOpenText,
  CreditCard,
  FileSpreadsheet,
  LayoutDashboard,
  Map,
  Megaphone,
  MessageSquareWarning,
  ReceiptText,
  ScrollText,
  Settings2,
  Store,
  Ticket,
  Users,
} from 'lucide-react';
import { get } from '../../lib/api';
import { useAsync } from '../../lib/hooks';
import type { AdminOverview } from '../../lib/types';
import { PortalLayout, type PortalNavItem } from '../../components/PortalLayout';

export default function AdminPortal() {
  const overviewReq = useAsync(() => get<AdminOverview>('/admin/overview'), []);
  const m = overviewReq.data?.metrics;

  const nav: PortalNavItem[] = [
    { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true, group: 'Monitor' },
    { to: '/admin/orders', label: 'Orders', icon: ReceiptText, badge: m?.activeOrders || undefined },
    { to: '/admin/restaurants', label: 'Restaurants', icon: Store, badge: m?.restaurants.pending || undefined },
    { to: '/admin/drivers', label: 'Riders', icon: Bike, badge: m?.drivers.pending || undefined },
    { to: '/admin/users', label: 'Customers & users', icon: Users },
    { to: '/admin/complaints', label: 'Complaints', icon: MessageSquareWarning, group: 'Support' },
    { to: '/admin/payments', label: 'Payments & refunds', icon: CreditCard },
    { to: '/admin/payouts', label: 'Payouts', icon: Banknote },
    { to: '/admin/ledger', label: 'Ledger', icon: BookOpenText, group: 'Finance' },
    { to: '/admin/reports', label: 'Financial reports', icon: FileSpreadsheet },
    { to: '/admin/cities', label: 'Cities & zones', icon: Map, group: 'Growth' },
    { to: '/admin/vouchers', label: 'Vouchers', icon: Ticket },
    { to: '/admin/campaigns', label: 'Ad campaigns', icon: Megaphone },
    { to: '/admin/audit', label: 'Audit log', icon: ScrollText, group: 'System' },
    { to: '/admin/config', label: 'Config status', icon: Settings2 },
  ];

  return (
    <PortalLayout portalName="Zimbabwe Super App HQ" portalHint="Super admin · Harare operations" nav={nav} accent="clay">
      <Outlet />
    </PortalLayout>
  );
}
