import { Suspense } from "react";
import { RecoveryForm } from "./recovery-form";

async function InvalidLink({ searchParams }: Pick<PageProps<"/login/recuperar">, "searchParams">) {
  const { invalid } = await searchParams;
  return invalid && <p className="form-error" role="alert">El enlace no es válido o expiró. Solicita otro y ábrelo en este navegador.</p>;
}

export default function RecoveryPage({ searchParams }: PageProps<"/login/recuperar">) {
  return (
    <>
      <h1 className="display">Recupera tu contraseña</h1>
      <Suspense><InvalidLink searchParams={searchParams} /></Suspense>
      <RecoveryForm />
    </>
  );
}
