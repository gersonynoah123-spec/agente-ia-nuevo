import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAuthedUser, getMemberships } from "@/lib/auth/workspaces";
import { FullScreenLoader } from "@/components/full-screen-loader";

async function Entry() {
  const user = await getAuthedUser();
  if (!user) redirect("/login");

  const memberships = await getMemberships();
  if (memberships.length > 1) redirect("/select-workspace");

  // 0 memberships (sin acceso) o exactamente 1: el inbox resuelve ambos casos.
  redirect("/inbox");
  return null;
}

export default function Page() {
  return (
    <Suspense fallback={<FullScreenLoader />}>
      <Entry />
    </Suspense>
  );
}
