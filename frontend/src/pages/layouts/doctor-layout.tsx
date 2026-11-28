import { Outlet } from "react-router"
import { DoctorSidebar, InternSidebar, PsychologistSidebar } from "@/components/doctor/doctor-sidebar"
import { SiteHeader } from "@/components/site-header"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"

export default function DoctorLayout() {
  return <ProfessionalLayout sidebar={<DoctorSidebar variant="inset" />} />
}

export function InternLayout() {
  return <ProfessionalLayout sidebar={<InternSidebar variant="inset" />} />
}

export function PsychologistLayout() {
  return <ProfessionalLayout sidebar={<PsychologistSidebar variant="inset" />} />
}

function ProfessionalLayout({ sidebar }: { sidebar: React.ReactNode }) {
  return <SidebarProvider style={{ "--sidebar-width": "calc(var(--spacing) * 72)", "--header-height": "calc(var(--spacing) * 12)" } as React.CSSProperties}>
    {sidebar}<SidebarInset><SiteHeader /><div className="flex flex-1 flex-col"><div className="@container/main flex flex-1 flex-col gap-2"><Outlet /></div></div></SidebarInset>
  </SidebarProvider>
}
