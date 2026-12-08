"use client";
import { Printer } from "lucide-react";

export function PrintButton() {
  return <button onClick={() => window.print()} className="btn-primary"><Printer className="size-4" />Imprimir / PDF</button>;
}
