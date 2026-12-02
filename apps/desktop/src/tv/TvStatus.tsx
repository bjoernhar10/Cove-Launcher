import type { PowerStatus } from "@cove/shared";
import { BatteryCharging, BatteryFull, BatteryLow, BatteryMedium } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api/index.ts";
import { useMessages } from "../i18n/index.ts";
import { formatTime } from "../lib/format.ts";

function BatteryIcon({ power }: { power: PowerStatus }) {
  if (power.charging) return <BatteryCharging aria-hidden />;
  if (power.percent <= 20) return <BatteryLow aria-hidden />;
  if (power.percent <= 60) return <BatteryMedium aria-hidden />;
  return <BatteryFull aria-hidden />;
}

/** Clock and battery in the TV mode's header; the battery only where there is one. */
export function TvStatus() {
  const t = useMessages();
  const [now, setNow] = useState(() => new Date());
  const [power, setPower] = useState<PowerStatus | null>(null);

  useEffect(() => {
    const tick = setInterval(() => {
      setNow(new Date());
    }, 15_000);
    return () => {
      clearInterval(tick);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const load = () => {
      api.gamepad.power().then(
        (status) => {
          if (active) setPower(status);
        },
        () => undefined,
      );
    };
    load();
    const timer = setInterval(load, 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return (
    <div className="ml-auto flex shrink-0 items-center gap-4 text-sm text-fg-muted">
      {power && (
        <span className="flex items-center gap-2" aria-label={t.tv.battery(power.percent, power.charging)} role="img">
          <BatteryIcon power={power} />
          <span aria-hidden className="num">
            {power.percent} %
          </span>
        </span>
      )}
      <time className="num text-base text-fg" dateTime={now.toISOString()}>
        {formatTime(now)}
      </time>
    </div>
  );
}
