import SingnInPage from "./pages/auth/SingnIn.tsx"
import SingnUpPage from "./pages/auth/SingnUp.tsx"

import { Toaster } from "./components/ui/sonner"

import AdminHome from "./pages/admin/Home.tsx"
import Etablissements from "./pages/admin/Etablissements.tsx"
import EtablissementAdmins from "./pages/admin/EtablissementAdmins.tsx"
import Patients from "./pages/admin/Patients.tsx"
import Doctors from "./pages/admin/Doctors.tsx"
import Interns from "./pages/admin/Interns.tsx"
import Psychologists from "./pages/admin/Psychologists.tsx"
import InternPatients from "./pages/intern/Patients.tsx"
import MonProfil from "./pages/admin/MonProfil.tsx"
import Interactions from "./pages/shared/Interactions"
import Statistics from "./pages/admin/Statistics"
import AuditLog from "./pages/admin/AuditLog.tsx"
import AdminLayout from "./pages/layouts/admin-layout.tsx"
import DoctorLayout, { InternLayout, PsychologistLayout } from "./pages/layouts/doctor-layout.tsx"
import DoctorHome from "./pages/doctor/Home.tsx"
import DoctorPatients from "./pages/doctor/Patients.tsx"
import PrescriptionPrint from "./pages/doctor/PrescriptionPrint.tsx"
import Treatments from "./pages/doctor/Treatments.tsx"
import DoctorInterns from "./pages/doctor/Interns.tsx"
import MedicalRecord from "./pages/doctor/MedicalRecord.tsx"
import MedicationLibrary from "./pages/shared/MedicationLibrary.tsx"
import Agenda from "./pages/shared/Agenda.tsx"

import Home from "./pages/publics/Home.tsx"
import ForgotPassword from "./pages/auth/ForgotPassword.tsx"
import VerifyCode from "./pages/auth/VerifyCode.tsx"
import ResetPassword from "./pages/auth/ResetPassword.tsx"
import ChangePassword from "./pages/auth/ChangePassword.tsx"

import ProtectedRoute from "./components/auth/ProtectedRoute.tsx"

import { createBrowserRouter, RouterProvider, Outlet, Navigate } from "react-router"
import AdminRoute, { AdminOnlyRoute, SuperadminRoute } from "./components/admin/RoleRoute.tsx"
import DoctorRoute, { InternRoute, PsychologistRoute } from "./components/doctor/DoctorRoute.tsx"
import { NuqsAdapter } from "nuqs/adapters/react-router/v8"

function RootLayout() {
  return (
    <NuqsAdapter>
      <Outlet />
    </NuqsAdapter>
  )
}

const router = createBrowserRouter([
  {
    element: <RootLayout />,
    children: [
      {
        path: "/",
        element: <Home />,
      },
      { path: "/auth/sign-in", Component: SingnInPage },
      { path: "/auth/sign-up", Component: SingnUpPage },
      { path: "/auth/mot-de-passe-oublie", Component: ForgotPassword },
      { path: "/auth/verifier-code", Component: VerifyCode },
      { path: "/auth/nouveau-mot-de-passe", Component: ResetPassword },
      {
        element: <ProtectedRoute />,
        children: [
          { path: "/auth/changer-mot-de-passe", Component: ChangePassword },
          {
            element: <DoctorRoute />,
            children: [{
              path: "/medecin",
              Component: DoctorLayout,
              children: [
                { index: true, Component: DoctorHome },
                { path: "patients", Component: DoctorPatients },
                { path: "patients/:patientId/dossier", Component: MedicalRecord },
                { path: "traitements", Component: Treatments },
                { path: "rendez-vous", element: <Agenda basePath="/medecin" /> },
                { path: "stagiaires", Component: DoctorInterns },
                { path: "medicaments", Component: MedicationLibrary },
                { path: "interactions", Component: Interactions },
              ],
            }, {
              // Ordonnance imprimable : page seule, sans menu, pour l'impression A4 ou le PDF.
              path: "/medecin/patients/:patientId/ordonnances/:prescriptionId/impression",
              Component: PrescriptionPrint,
            }],
          },
          {
            element: <InternRoute />,
            children: [{
              path: "/stagiaire",
              Component: InternLayout,
              children: [
                { index: true, element: <Navigate to="patients" replace /> },
                { path: "patients", Component: InternPatients },
                { path: "patients/:patientId/dossier", Component: MedicalRecord },
              ],
            }],
          },
          {
            element: <PsychologistRoute />,
            children: [{
              path: "/psychologue",
              Component: PsychologistLayout,
              children: [
                { index: true, element: <Navigate to="patients" replace /> },
                { path: "patients", element: <InternPatients space="psychologist" /> },
                { path: "rendez-vous", element: <Agenda basePath="/psychologue" psychologist /> },
                { path: "patients/:patientId/dossier", Component: MedicalRecord },
              ],
            }],
          },
          {
            element: <AdminRoute />,
            children: [
              {
                path: "/admin",
                Component: AdminLayout,
                children: [
                  {
                    index: true,
                    Component: AdminHome,
                  },
                  {
                    element: <SuperadminRoute />,
                    children: [
                      { path: "etablissements", Component: Etablissements },
                      { path: "etablissements/:id/admins", Component: EtablissementAdmins },
                    ],
                  },
                  { element: <AdminOnlyRoute />, children: [{ path: "medecins", Component: Doctors }, { path: "stagiaires", Component: Interns }, { path: "psychologues", Component: Psychologists }] },
                  {
                    path: "patients",
                    Component: Patients,
                  },
                  { path: "medicaments", Component: MedicationLibrary },
                  { path: "interactions", Component: Interactions },
                  { path: "journal", Component: AuditLog },
                  { path: "statistiques", Component: Statistics },
                  {
                    path: "profil",
                    Component: MonProfil,
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
])

function App() {
  return (
    <>
      <Toaster />
      <RouterProvider router={router} />
    </>
  )
}

export default App
