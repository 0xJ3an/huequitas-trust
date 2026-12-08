"use client";
import { useEffect, useState } from "react";

const f = (d: Date, tz: string) => d.toLocaleTimeString("es-EC", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

export function Clocks() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); const id = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(id); }, []);
  return (
    <div className="mono flex gap-4 text-[11.5px] text-ink-2" suppressHydrationWarning>
      <span><span className="text-ink-3">UTC </span>{now ? f(now, "UTC") : "--:--:--"}</span>
      <span><span className="text-ink-3">ECU </span>{now ? f(now, "America/Guayaquil") : "--:--:--"}</span>
    </div>
  );
}
