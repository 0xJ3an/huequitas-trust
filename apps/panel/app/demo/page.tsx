import Script from "next/script";
import { notFound } from "next/navigation";
import { BUSINESSES } from "@huequitas/core";
import { DemoApp } from "./demo-app";

export const metadata = { title: "Huequitas — entorno controlado" };

export default async function DemoPage() {
  if (process.env.PANEL_ENV === "production") notFound();
  return (
    <>
      <Script src="/tracker.js" strategy="beforeInteractive" />
      <DemoApp businesses={BUSINESSES.map((b) => ({ ...b }))} />
    </>
  );
}
