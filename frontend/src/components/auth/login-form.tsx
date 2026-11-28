import { zodResolver } from "@hookform/resolvers/zod"
import { Controller, useForm } from "react-hook-form"
import { useState } from "react"
import { NavLink, useNavigate } from "react-router"

import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { authClient } from "@/lib/auth-client"
import { signInSchema, type TypeSignInSchema } from "@/zod-schemas/auth"
import { cn } from "cn"
import { toast } from "sonner"
import { Spinner } from "../ui/spinner"
import { getDashboardPath } from "@/lib/auth-routing"
import { api } from "@/lib/api"

export function LoginForm({
  className,
  ...props
}: React.ComponentProps<"form">) {
  const navigate = useNavigate()
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false)

  const form = useForm<TypeSignInSchema>({
    resolver: zodResolver(signInSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  })

  async function onSubmit(loginData: TypeSignInSchema) {
    await authClient.signIn.email(
      {
        email: loginData.email,
        password: loginData.password,
      },
      {
        onSuccess: (ctx) => {
          const associationCode = sessionStorage.getItem("medtrack:association-code")
          if (associationCode) {
            void api.post("/patients/invitations/accept", { code: associationCode }).then(() => {
              sessionStorage.removeItem("medtrack:association-code")
              toast.success("Compte associé à votre médecin")
            }).catch((error) => toast.error("Code médecin non appliqué", { description: error instanceof Error ? error.message : "Vérifiez le code auprès de votre médecin." }))
          }
          toast.success("Connexion réussie", {
            description: "Vous êtes maintenant connecté.",
          })
          const role = ctx.data.user.role
          const dashboard = getDashboardPath(role)
          navigate(dashboard, {
            replace: true,
            ...(dashboard === "/admin" ? { state: { showAdminLoader: true } } : {}),
          })
          form.reset()
        },
        onError: (ctx) => {
          toast.error("Connexion impossible", {
            description: ctx.error.message,
          })
        },
      },
    )
  }

  async function onGoogleSignIn() {
    setIsGoogleSubmitting(true)
    await authClient.signIn.social({
      provider: "google",
      callbackURL: window.location.origin,
      errorCallbackURL: `${window.location.origin}/auth/sign-in`,
    }, {
      onError: (ctx) => {
        toast.error("Connexion Google impossible", {
          description: ctx.error.message,
        })
        setIsGoogleSubmitting(false)
      },
    })
  }

  return (
    <form
      onSubmit={form.handleSubmit(onSubmit)}
      className={cn("flex flex-col gap-6", className)}
      {...props}
    >
      <FieldGroup>
        <div className="flex flex-col items-center gap-1 text-center">
          <h1 className="text-2xl font-bold">Connectez-vous à votre compte</h1>
          <p className="text-sm text-balance text-muted-foreground">
            Saisissez votre adresse e-mail et votre mot de passe pour vous
            connecter.
          </p>
        </div>

        <Controller
          name="email"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field>
              <FieldLabel htmlFor="email">Adresse e-mail</FieldLabel>
              <Input
                id="email"
                type="email"
                placeholder="exemple@email.com"
                autoComplete="email"
                {...field}
              />
              {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
            </Field>
          )}
        />

        <Controller
          name="password"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field>
              <FieldLabel htmlFor="password">Mot de passe</FieldLabel>
              <Input
                id="password"
                type="password"
                placeholder="••••••••"
                autoComplete="current-password"
                {...field}
              />
              {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
            </Field>
          )}
        />

        <Field>
          <Button
            type="submit"
            className="w-full"
            disabled={form.formState.isSubmitting}
          >
            {form.formState.isSubmitting ? <Spinner /> : "Se connecter"}
          </Button>
        </Field>

        <FieldSeparator>Ou continuer avec</FieldSeparator>

        <Field>
          <Button variant="outline" type="button" className="w-full" disabled={isGoogleSubmitting} onClick={() => void onGoogleSignIn()}>
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              className="size-4"
            >
              <path
                d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12.173 12 12.173c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"
                fill="currentColor"
              />
            </svg>
            {isGoogleSubmitting ? <Spinner /> : "Continuer avec Google"}
          </Button>
          <FieldDescription className="px-6 text-center">
            Vous n’avez pas encore de compte ?{" "}
            <NavLink
              to="/auth/sign-up"
              className="font-medium underline underline-offset-4"
            >
              Créer un compte
            </NavLink>
          </FieldDescription>
          <FieldDescription className="px-6 text-center">
            <NavLink to="/auth/mot-de-passe-oublie" className="font-medium text-primary underline-offset-4 hover:underline">
              Mot de passe oublié ?
            </NavLink>
          </FieldDescription>
        </Field>
      </FieldGroup>
    </form>
  )
}
