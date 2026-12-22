import { ROUTES } from "@/config/routes";
import { getLocale, getT } from "@/i18n/server";
import { pageMetadata } from "@/lib/metadata";

export async function generateMetadata() {
  const t = await getT();
  return pageMetadata(t("privacy.title"), t("privacy.intro"), ROUTES.privacy, await getLocale());
}

export default async function Page() {
  const t = await getT();
  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-12">
      <h1 className="font-heading text-3xl font-bold">{t("privacy.title")}</h1>
      <p>{t("privacy.intro")}</p>
      <p>{t("privacy.tokens")}</p>
      <p>{t("privacy.rights")}</p>
    </main>
  );
}
