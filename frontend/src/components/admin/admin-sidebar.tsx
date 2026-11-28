import * as React from "react"

import { NavMain } from "@/components/nav-main"
import { NavUser } from "@/components/nav-user"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import {
  LayoutDashboardIcon,
  ChartBarIcon,
  UsersIcon,
  HospitalIcon,
  HeartPulseIcon,
  UserRoundIcon,
  PillIcon,
  GraduationCapIcon,
  BrainIcon,
  ShieldCheckIcon,
  FlaskConicalIcon,
} from "lucide-react"
import { NavStructures } from "./nav-structures"
import { NavLink } from "react-router"
import { authClient } from "@/lib/auth-client"

const data = {
  navMain: [
    {
      title: "Tableau de bord",
      url: "/admin",
      icon: <LayoutDashboardIcon />,
    },
    {
      title: "Statistiques",
      url: "/admin/statistiques",
      icon: <ChartBarIcon />,
    },
    {
      title: "Médecins",
      url: "/admin/medecins",
      icon: <UsersIcon />,
    },
    {
      title: "Stagiaires",
      url: "/admin/stagiaires",
      icon: <GraduationCapIcon />,
    },
    {
      title: "Psychologues",
      url: "/admin/psychologues",
      icon: <BrainIcon />,
    },
    {
      title: "Patients",
      url: "/admin/patients",
      icon: <UserRoundIcon />,
    },
    {
      title: "Bibliothèque médicamenteuse",
      url: "/admin/medicaments",
      icon: <PillIcon />,
    },
    {
      title: "Substances et interactions",
      url: "/admin/interactions",
      icon: <FlaskConicalIcon />,
    },
    {
      title: "Journal d’audit",
      url: "/admin/journal",
      icon: <ShieldCheckIcon />,
    },
  ],
  structures: [
    {
      name: "Établissements",
      url: "/admin/etablissements",
      icon: <HospitalIcon />,
    },
  ],
}

export function AdminSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { data: session } = authClient.useSession()
  const roles = String(session?.user.role ?? "").split(",").map((role) => role.trim())
  const navMain = data.navMain
    .filter((item) => !["Médecins", "Stagiaires", "Psychologues"].includes(item.title) || roles.includes("admin"))
  const structures = roles.includes("superadmin")
    ? data.structures
    : data.structures.filter((item) => item.name !== "Établissements")

  return (
    <Sidebar collapsible="offcanvas" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              className="data-[slot=sidebar-menu-button]:p-1.5! hover:bg-sidebar-accent"
              render={<NavLink to="/admin" />}
            >
              <div className="flex size-7 items-center justify-center rounded-lg bg-teal-800 text-white shadow-2xs dark:bg-teal-600">
                <HeartPulseIcon className="size-4" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="text-sm font-bold tracking-tight">MedTrack</span>
                <span className="text-[10px] text-muted-foreground uppercase font-semibold">Portail Admin</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavMain items={navMain} />
        <NavStructures items={structures} />
        
      </SidebarContent>
      <SidebarFooter>
        <NavUser />
      </SidebarFooter>
    </Sidebar>
  )
}
