import type { Assignment, ShiftType } from "@/types";
import { segments } from "./shifts";

function stamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function esc(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Piega le righe a 75 byte come chiede RFC 5545. */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let cur = "";
  let len = 0;
  for (const ch of line) {
    const l = new TextEncoder().encode(ch).length;
    if (len + l > (parts.length === 0 ? 75 : 74)) {
      parts.push(cur);
      cur = "";
      len = 0;
    }
    cur += ch;
    len += l;
  }
  parts.push(cur);
  return parts.join("\r\n ");
}

/**
 * File .ics con i turni che hanno un orario (riposi e ferie esclusi).
 * Gli UID sono stabili: reimportando una versione nuova, i calendari che lo
 * gestiscono aggiornano gli eventi invece di duplicarli.
 */
export function buildIcs(opts: {
  calendarName: string;
  planId: string;
  teamName: string;
  assignments: Assignment[];
  shiftTypes: ShiftType[];
  serviceNames?: Record<string, string>;
  now?: number;
}): string {
  const map = new Map(opts.shiftTypes.map((t) => [t.id, t]));
  const now = stamp(opts.now ?? Date.now());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Staffetta//Turni//IT",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(opts.calendarName)}`,
  ];
  for (const a of opts.assignments) {
    const st = map.get(a.shift_type_id);
    if (!st) continue;
    const service = a.service_id ? opts.serviceNames?.[a.service_id] : undefined;
    // farmacia: l'orario è quello scritto nella casella, non quello del tipo di turno
    const own = a.start_time && a.end_time ? { ...st, start_time: a.start_time, end_time: a.end_time, start_time2: a.start_time2 ?? null, end_time2: a.end_time2 ?? null } : st;
    segments(a.day, own).forEach((seg, i) => {
      const title = `${st.name}${service ? ` · ${service}` : ""} · ${opts.teamName}`;
      lines.push(
        "BEGIN:VEVENT",
        `UID:${opts.planId}-${a.person_id}-${a.day}-${a.shift_type_id.slice(0, 8)}-${i}@staffetta`,
        `DTSTAMP:${now}`,
        `DTSTART:${stamp(seg.start)}`,
        `DTEND:${stamp(seg.end)}`,
        `SUMMARY:${esc(title)}`,
        ...(a.note ? [`DESCRIPTION:${esc(a.note)}`] : []),
        "END:VEVENT",
      );
    });
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
