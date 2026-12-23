import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { listNotifications } from "@/data/api";

/** Campanella nell'intestazione: il numero è quello delle notifiche non lette. */
export function NotificationBell() {
  const q = useQuery({ queryKey: ["notifications"], queryFn: listNotifications, refetchInterval: 60_000, refetchOnWindowFocus: true });
  const unread = (q.data ?? []).filter((n) => !n.read_at).length;
  return (
    <Link to="/notifiche" className="relative flex h-9 w-9 items-center justify-center rounded-md text-sub hover:text-ink" aria-label={unread ? `Notifiche, ${unread} da leggere` : "Notifiche"}>
      <Bell size={20} />
      {unread > 0 && (
        <span className="absolute right-0 top-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-signal px-1 text-[11px] font-semibold leading-none text-onsignal tnum">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
}
