import type { Role } from "@/generated/prisma/client";
import type { ComponentType, SVGProps } from "react";
import {
  HomeIcon,
  ToolIcon,
  TeacherIcon,
  CompassIcon,
  BookIcon,
  MosqueIcon,
  AwardIcon,
  LogIcon,
  SettingsIcon,
  CalendarIcon,
  StatsIcon,
  ShieldIcon,
} from "@/components/icons";

export type NavItem = {
  href: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  roles: Role[];
  /** صفحات أخرى مجموعة تحت نفس التبويب، ليبقى مظلّلًا عند فتحها */
  also?: string[];
};

export function isNavItemActive(item: NavItem, pathname: string): boolean {
  if (item.href === "/") return pathname === "/";
  return [item.href, ...(item.also ?? [])].some((href) => pathname.startsWith(href));
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "الرئيسية", icon: HomeIcon, roles: ["DEVELOPER", "ADMIN", "SUPERVISOR", "TEACHER"] },
  { href: "/developer", label: "لوحة المطورة", icon: ToolIcon, roles: ["DEVELOPER"] },
  { href: "/teachers", label: "المعلمات", icon: TeacherIcon, roles: ["DEVELOPER", "ADMIN", "SUPERVISOR"] },
  { href: "/supervisors", label: "المشرفات", icon: CompassIcon, roles: ["DEVELOPER", "ADMIN"] },
  { href: "/students", label: "الطالبات", icon: BookIcon, roles: ["DEVELOPER", "ADMIN", "SUPERVISOR", "TEACHER"] },
  { href: "/halaqat", label: "الحلقات", icon: MosqueIcon, roles: ["DEVELOPER", "ADMIN", "SUPERVISOR", "TEACHER"] },
  { href: "/supervisor-dashboard", label: "لوحة الإشراف والمتابعة", icon: ShieldIcon, roles: ["DEVELOPER", "ADMIN", "SUPERVISOR"] },
  { href: "/statistics", label: "الإحصاءات والتقارير", icon: StatsIcon, roles: ["DEVELOPER", "ADMIN", "SUPERVISOR", "TEACHER"] },
  { href: "/attendance", label: "الحضور والإجازات", icon: CalendarIcon, roles: ["DEVELOPER", "ADMIN", "SUPERVISOR", "TEACHER"] },
  { href: "/honor-board", also: ["/certificates", "/achievements"], label: "التكريم والإنجازات", icon: AwardIcon, roles: ["DEVELOPER", "ADMIN", "SUPERVISOR", "TEACHER"] },
  { href: "/audit-log", label: "سجل الحركات", icon: LogIcon, roles: ["DEVELOPER", "ADMIN"] },
  { href: "/settings", label: "الإعدادات", icon: SettingsIcon, roles: ["DEVELOPER", "ADMIN", "SUPERVISOR", "TEACHER"] },
];

export const ROLE_LABELS: Record<Role, string> = {
  DEVELOPER: "مطورة",
  ADMIN: "مديرة",
  SUPERVISOR: "مشرفة",
  TEACHER: "معلمة",
};
