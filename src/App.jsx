import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  LayoutDashboard, Users, CalendarDays, Package, Receipt, Plus, X,
  Search, Trash2, Pencil, Check, Clock, DollarSign, AlertCircle,
  ChevronRight, ChevronLeft, ChevronUp, ChevronDown, Repeat, List as ListIcon, Grid3x3,
  StickyNote, Video, ExternalLink, Download, Briefcase, Wallet, Tag, Bell, Mail, Send, Users2, ClipboardList, Star, GraduationCap
} from "lucide-react";

const STORAGE_KEY = "work-os-data-v1";

/* ---------------- job types & color palette ---------------- */

const JOB_TYPE_META = {
  salaried: { label: "Salaried", icon: Briefcase, hint: "Fixed pay per period" },
  hourly: { label: "Hourly", icon: Clock, hint: "Clock in/out, wage + tips" },
  gig: { label: "Gig / Clients", icon: Users, hint: "Book & invoice your own clients" },
};

const COLOR_PALETTE = [
  { dot: "bg-orange-500", text: "text-orange-700", bg: "bg-orange-50", border: "border-orange-500", hex: "#f97316" },
  { dot: "bg-indigo-500", text: "text-indigo-700", bg: "bg-indigo-50", border: "border-indigo-500", hex: "#6366f1" },
  { dot: "bg-rose-500", text: "text-rose-700", bg: "bg-rose-50", border: "border-rose-500", hex: "#f43f5e" },
  { dot: "bg-emerald-500", text: "text-emerald-700", bg: "bg-emerald-50", border: "border-emerald-500", hex: "#10b981" },
  { dot: "bg-sky-500", text: "text-sky-700", bg: "bg-sky-50", border: "border-sky-500", hex: "#0ea5e9" },
  { dot: "bg-amber-500", text: "text-amber-700", bg: "bg-amber-50", border: "border-amber-500", hex: "#f59e0b" },
  { dot: "bg-fuchsia-500", text: "text-fuchsia-700", bg: "bg-fuchsia-50", border: "border-fuchsia-500", hex: "#d946ef" },
  { dot: "bg-teal-500", text: "text-teal-700", bg: "bg-teal-50", border: "border-teal-500", hex: "#14b8a6" },
];
const colorForJob = (job) => COLOR_PALETTE[(job?.colorIndex ?? 0) % COLOR_PALETTE.length];

/* ---------------- generic helpers ---------------- */

const uid = () => Math.random().toString(36).slice(2, 10);
const todayStr = () => new Date().toISOString().slice(0, 10);
const fmtMoney = (n) => `$${Number(n || 0).toFixed(2)}`;
const fmtDate = (d) => new Date(d + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SLOT_START_MIN = 6 * 60;
const SLOT_END_MIN = 22 * 60;
const SLOT_STEP = 30;

const toDate = (isoStr) => new Date(isoStr + "T00:00:00");
const toISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (isoStr, n) => { const d = toDate(isoStr); d.setDate(d.getDate() + n); return toISO(d); };
const addMonths = (isoStr, n) => { const d = toDate(isoStr); d.setMonth(d.getMonth() + n); return toISO(d); };
const startOfWeek = (isoStr) => { const d = toDate(isoStr); const dow = d.getDay(); d.setDate(d.getDate() + (dow === 0 ? -6 : 1 - dow)); return toISO(d); };
const minutesToTime = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const timeToMinutes = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };

function generateSeriesDates(startDate, daysOfWeek, endType, endCount, endDate) {
  const dates = [];
  let cursor = startDate;
  let count = 0;
  for (let i = 0; i < 500; i++) {
    const dow = toDate(cursor).getDay();
    if (endType === "date" && cursor > endDate) break;
    if (daysOfWeek.includes(dow)) {
      dates.push(cursor);
      count++;
      if (endType === "count" && count >= endCount) break;
    }
    cursor = addDays(cursor, 1);
  }
  return dates;
}
function isWithinAvailability(jobId, date, time, duration, data) {
  const rules = (data.availability || []).filter((a) => a.jobId === jobId);
  if (rules.length === 0) return null; // no rules set = nothing to check against
  const dow = toDate(date).getDay();
  const startMin = timeToMinutes(time);
  const endMin = startMin + Number(duration || 0);
  return rules.some((r) => r.daysOfWeek.includes(dow) && startMin >= timeToMinutes(r.startTime) && endMin <= timeToMinutes(r.endTime));
}

function hasScheduleConflict(date, time, duration, data) {
  const startMin = timeToMinutes(time);
  const endMin = startMin + Number(duration || 0);
  const overlaps = (evTime, evDuration) => {
    const s = timeToMinutes(evTime);
    const e = s + Number(evDuration || 0);
    return startMin < e && s < endMin;
  };
  const bookingConflict = data.bookings.some((b) => b.date === date && b.status !== "cancelled" && overlaps(b.time, b.duration));
  const shiftConflict = data.shifts.some((s) => s.date === date && s.status !== "cancelled" && overlaps(s.time, s.duration));
  return bookingConflict || shiftConflict;
}

function generateSeriesInstances(base, daysOfWeek, endType, endCount, endDate) {
  return generateSeriesDates(base.date, daysOfWeek, endType, endCount, endDate).map((date) => ({ ...base, id: uid(), date }));
}

/* ---- calendar invite helpers (gig bookings only) ---- */
const pad2 = (n) => String(n).padStart(2, "0");
const icsStamp = (date, time) => `${date.replace(/-/g, "")}T${time.replace(":", "")}00`;
const icsEndStamp = (date, time, duration) => {
  const start = new Date(`${date}T${time}:00`);
  const end = new Date(start.getTime() + duration * 60000);
  return `${end.getFullYear()}${pad2(end.getMonth() + 1)}${pad2(end.getDate())}T${pad2(end.getHours())}${pad2(end.getMinutes())}00`;
};
const nowStamp = () => {
  const n = new Date();
  return `${n.getFullYear()}${pad2(n.getMonth() + 1)}${pad2(n.getDate())}T${pad2(n.getHours())}${pad2(n.getMinutes())}${pad2(n.getSeconds())}`;
};
function buildInviteText(booking, clientName, serviceName) {
  const title = `${serviceName || "Session"} with ${clientName || "Client"}`;
  const descLines = [
    serviceName ? `Service: ${serviceName}` : "",
    booking.provider ? `With: ${booking.provider}` : "",
    booking.meetingLink ? `Join: ${booking.meetingLink}` : "",
    booking.notes ? `Notes: ${booking.notes}` : "",
  ].filter(Boolean);
  return { title, description: descLines.join("\n") };
}
function buildICS(booking, clientName, serviceName) {
  const { title, description } = buildInviteText(booking, clientName, serviceName);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Work OS//Session//EN", "BEGIN:VEVENT",
    `UID:${booking.id}@work-os`, `DTSTAMP:${nowStamp()}`,
    `DTSTART:${icsStamp(booking.date, booking.time)}`,
    `DTEND:${icsEndStamp(booking.date, booking.time, booking.duration)}`,
    `SUMMARY:${title}`,
    booking.meetingLink ? `URL:${booking.meetingLink}` : "",
    booking.meetingLink ? `LOCATION:${booking.meetingLink}` : "",
    `DESCRIPTION:${description.replace(/\n/g, "\\n")}`,
    "END:VEVENT", "END:VCALENDAR",
  ].filter(Boolean).join("\r\n");
}
function downloadICS(booking, clientName, serviceName) {
  const blob = new Blob([buildICS(booking, clientName, serviceName)], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `session-${booking.date}-${booking.time.replace(":", "")}.ics`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
}
function googleCalendarLink(booking, clientName, serviceName) {
  const { title, description } = buildInviteText(booking, clientName, serviceName);
  const params = new URLSearchParams({
    action: "TEMPLATE", text: title,
    dates: `${icsStamp(booking.date, booking.time)}/${icsEndStamp(booking.date, booking.time, booking.duration)}`,
    details: description, location: booking.meetingLink || "",
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/* ---------------- seed data (Jinho is just an example) ---------------- */

const seedData = () => {
  const jobBank = uid(), jobServer = uid(), jobPT = uid(), jobEdu = uid(), jobCook = uid();
  const client1 = uid(), client2 = uid(), client3 = uid();
  const eduClient1 = uid();
  const cookClient1 = uid();
  const svc1 = uid(), svc2 = uid(), svc3 = uid();
  const eduSvc1 = uid();
  const cookSvc1 = uid();
  const groupId1 = uid();
  const bootcampGroupRecordId = uid();
  const onboardingCourseId = uid();
  return {
    jobs: [
      { id: jobBank, name: "Bank Teller", employer: "First Metro Bank", type: "salaried", colorIndex: 0, salary: { amount: 2100, frequency: "biweekly" }, trackShiftsOnCalendar: false, createdAt: todayStr() },
      { id: jobServer, name: "Server", employer: "Harbor Grill (seasonal)", type: "hourly", colorIndex: 1, hourly: { rate: 16, tracksTips: true }, createdAt: todayStr() },
      { id: jobPT, name: "Personal Training", employer: "Self-employed", type: "gig", colorIndex: 2, createdAt: todayStr() },
      { id: jobEdu, name: "Online Tutoring", employer: "Self-employed", type: "gig", colorIndex: 3, createdAt: todayStr() },
      { id: jobCook, name: "Private Chef Events", employer: "Self-employed", type: "gig", colorIndex: 4, createdAt: todayStr() },
    ],
    shifts: [
      { id: uid(), jobId: jobServer, date: todayStr(), time: "17:00", duration: 300, tips: 0, status: "scheduled", notes: "", seriesId: null },
    ],
    paychecks: [
      { id: uid(), jobId: jobBank, date: addDays(todayStr(), -14), amount: 2100, notes: "" },
    ],
    clients: [
      { id: client1, jobId: jobPT, name: "Maria Chen", email: "maria@example.com", phone: "555-0101", notes: "Prefers mornings.", archived: false, allergies: "", preferences: "", patchTestDate: "", guardianName: "", guardianEmail: "", guardianPhone: "", goals: [{ id: uid(), title: "Run a 5k", target: "sub-30min", targetDate: addDays(todayStr(), 60), checkins: [{ id: uid(), date: addDays(todayStr(), -10), value: "34min", note: "Felt strong" }] }], progressRecords: [{ id: uid(), date: addDays(todayStr(), -30), type: "Monthly checkup", value: "168 lbs", notes: "Down 3 lbs from last month, resting heart rate improved." }, { id: uid(), date: addDays(todayStr(), -60), type: "Monthly checkup", value: "171 lbs", notes: "Baseline measurement." }], createdAt: addDays(todayStr(), -200) },
      { id: client2, jobId: jobPT, name: "Jordan Lee", email: "jordan@example.com", phone: "555-0102", notes: "", archived: false, allergies: "", preferences: "Prefers written cues over verbal demonstration.", patchTestDate: "", guardianName: "Sam Lee", guardianEmail: "sam.lee@example.com", guardianPhone: "555-0199", goals: [], progressRecords: [], createdAt: addDays(todayStr(), -60) },
      { id: client3, jobId: jobPT, name: "Priya Nair", email: "priya@example.com", phone: "555-0103", notes: "", archived: false, allergies: "Sensitive to certain adhesive tapes", preferences: "", patchTestDate: addDays(todayStr(), -40), guardianName: "", guardianEmail: "", guardianPhone: "", goals: [], progressRecords: [], createdAt: addDays(todayStr(), -20) },
      { id: eduClient1, jobId: jobEdu, name: "Devon Michaels", email: "devon.m@example.com", phone: "555-0210", notes: "Studying for the SAT.", archived: false, allergies: "", preferences: "Prefers worked examples before independent practice.", patchTestDate: "", guardianName: "Renee Michaels", guardianEmail: "renee.m@example.com", guardianPhone: "555-0299", goals: [{ id: uid(), title: "SAT math score", target: "700+", targetDate: addDays(todayStr(), 90), checkins: [] }], progressRecords: [], createdAt: addDays(todayStr(), -45) },
      { id: cookClient1, jobId: jobCook, name: "The Whitfield Family", email: "whitfields@example.com", phone: "555-0310", notes: "Anniversary dinner, 8 guests.", archived: false, allergies: "One guest has a shellfish allergy", preferences: "", patchTestDate: "", guardianName: "", guardianEmail: "", guardianPhone: "", goals: [], progressRecords: [], createdAt: addDays(todayStr(), -10) },
    ],
    groups: [
      { id: bootcampGroupRecordId, jobId: jobPT, name: "Tuesday Bootcamp Crew", memberClientIds: [client1, client2, client3], archived: false, createdAt: addDays(todayStr(), -90) },
    ],
    services: [
      { id: svc1, jobId: jobPT, name: "1:1 Training Session", duration: 60, price: 85, depositType: "fixed", depositValue: 20 },
      { id: svc2, jobId: jobPT, name: "Group Bootcamp Class", duration: 45, price: 25, depositType: "none", depositValue: 0 },
      { id: svc3, jobId: jobPT, name: "Fitness Assessment", duration: 45, price: 60, depositType: "none", depositValue: 0 },
      { id: eduSvc1, jobId: jobEdu, name: "1:1 Tutoring Session", duration: 60, price: 45, depositType: "none", depositValue: 0 },
      { id: cookSvc1, jobId: jobCook, name: "Private Dinner Party (per event)", duration: 180, price: 450, depositType: "percent", depositValue: 25 },
    ],
    packages: [
      { id: uid(), jobId: jobPT, name: "10-Session Pack", serviceId: svc1, sessions: 10, price: 750, validityDays: 120 },
    ],
    courses: [
      { id: onboardingCourseId, jobId: jobPT, name: "New Client Onboarding", description: "Standard 4-step ramp for every new training client.", steps: [
        { id: uid(), serviceId: svc3, label: "Initial assessment" },
        { id: uid(), serviceId: svc1, label: "" },
        { id: uid(), serviceId: svc1, label: "" },
        { id: uid(), serviceId: svc2, label: "First group class" },
      ] },
    ],
    enrollments: [
      { id: uid(), jobId: jobPT, clientId: client2, courseId: onboardingCourseId, currentStepIndex: 1, status: "active", startedAt: addDays(todayStr(), -14) },
    ],
    bookings: [
      { id: uid(), jobId: jobPT, clientId: client1, serviceId: svc1, date: todayStr(), time: "09:00", duration: 60, provider: "", status: "scheduled", price: 85, notes: "", clientPackageId: null, invoiced: false, seriesId: null, isOnline: false, meetingLink: "", groupId: null, groupRecordId: null, addOns: [{ id: uid(), name: "Recovery band (retail)", price: 15 }], depositRequired: 20, depositPaid: true },
      { id: uid(), jobId: jobPT, clientId: client2, serviceId: svc1, date: todayStr(), time: "18:00", duration: 60, provider: "", status: "scheduled", price: 85, notes: "", clientPackageId: null, invoiced: false, seriesId: null, isOnline: true, meetingLink: "https://zoom.us/j/1234567890", groupId: null, groupRecordId: null, addOns: [], depositRequired: 20, depositPaid: false },
      { id: uid(), jobId: jobPT, clientId: client1, serviceId: svc2, date: todayStr(), time: "12:00", duration: 45, provider: "", status: "scheduled", price: 25, notes: "", clientPackageId: null, invoiced: false, seriesId: null, isOnline: false, meetingLink: "", groupId: groupId1, groupRecordId: bootcampGroupRecordId, capacity: 6, addOns: [], depositRequired: 0, depositPaid: false },
      { id: uid(), jobId: jobPT, clientId: client2, serviceId: svc2, date: todayStr(), time: "12:00", duration: 45, provider: "", status: "scheduled", price: 25, notes: "", clientPackageId: null, invoiced: false, seriesId: null, isOnline: false, meetingLink: "", groupId: groupId1, groupRecordId: bootcampGroupRecordId, capacity: 6, addOns: [], depositRequired: 0, depositPaid: false },
      { id: uid(), jobId: jobPT, clientId: client3, serviceId: svc2, date: todayStr(), time: "12:00", duration: 45, provider: "", status: "scheduled", price: 25, notes: "", clientPackageId: null, invoiced: false, seriesId: null, isOnline: false, meetingLink: "", groupId: groupId1, groupRecordId: bootcampGroupRecordId, capacity: 6, addOns: [], depositRequired: 0, depositPaid: false },
      { id: uid(), jobId: jobPT, clientId: client1, serviceId: svc2, date: addDays(todayStr(), -7), time: "12:00", duration: 45, provider: "", status: "completed", price: 25, notes: "", clientPackageId: null, invoiced: false, seriesId: null, isOnline: false, meetingLink: "", groupId: uid(), groupRecordId: bootcampGroupRecordId, capacity: 6, addOns: [], depositRequired: 0, depositPaid: false },
      { id: uid(), jobId: jobPT, clientId: client2, serviceId: svc2, date: addDays(todayStr(), -7), time: "12:00", duration: 45, provider: "", status: "completed", price: 25, notes: "", clientPackageId: null, invoiced: false, seriesId: null, isOnline: false, meetingLink: "", groupId: uid(), groupRecordId: bootcampGroupRecordId, capacity: 6, addOns: [], depositRequired: 0, depositPaid: false },
      { id: uid(), jobId: jobEdu, clientId: eduClient1, serviceId: eduSvc1, date: todayStr(), time: "16:00", duration: 60, provider: "", status: "scheduled", price: 45, notes: "", prepNotes: "Pull last week's practice test results before the session.", clientPackageId: null, invoiced: false, seriesId: null, isOnline: true, meetingLink: "https://zoom.us/j/9876543210", groupId: null, groupRecordId: null, addOns: [], depositRequired: 0, depositPaid: false },
      { id: uid(), jobId: jobCook, clientId: cookClient1, serviceId: cookSvc1, date: addDays(todayStr(), 6), time: "18:00", duration: 180, provider: "", status: "scheduled", price: 450, notes: "Anniversary dinner — shellfish allergy on file.", prepNotes: "Shop for ingredients 2 days out. No shellfish anywhere near prep — cross-contamination risk. Confirm final headcount by Thu.", clientPackageId: null, invoiced: false, seriesId: null, isOnline: false, meetingLink: "", groupId: null, groupRecordId: null, addOns: [{ id: uid(), name: "Wine pairing", price: 60 }], depositRequired: 112.5, depositPaid: false },
    ],
    invoices: [],
    expenses: [
      { id: uid(), jobId: jobPT, clientId: client1, groupRecordId: null, date: addDays(todayStr(), -3), description: "Resistance bands", category: "Equipment", amount: 42.5, recurring: false, frequency: null },
      { id: uid(), jobId: jobCook, clientId: cookClient1, groupRecordId: null, date: addDays(todayStr(), -1), description: "Ingredients — anniversary dinner", category: "Supplies", amount: 180, recurring: false, frequency: null },
      { id: uid(), jobId: jobPT, clientId: null, groupRecordId: bootcampGroupRecordId, date: addDays(todayStr(), -5), description: "Studio rental — bootcamp class", category: "Other", amount: 60, recurring: false, frequency: null },
      { id: uid(), jobId: null, clientId: null, groupRecordId: null, date: addDays(todayStr(), 5), description: "Phone bill", category: "Other", amount: 65, recurring: true, frequency: "monthly" },
    ],
    settings: { autoComplete: false, completionBufferMinutes: 15 },
    availability: [
      { id: uid(), jobId: jobPT, daysOfWeek: [1, 2, 3, 4, 5], startTime: "06:00", endTime: "12:00" },
      { id: uid(), jobId: jobPT, daysOfWeek: [1, 3, 5], startTime: "17:00", endTime: "20:00" },
    ],
    requests: [
      { id: uid(), jobId: jobPT, clientId: client3, serviceId: svc1, requestedDate: addDays(todayStr(), 2), requestedTime: "20:30", duration: 60, price: 85, notes: "Asked about a later evening slot", status: "pending", createdAt: todayStr() },
    ],
  };
};

function collapseGroups(evs) {
  const seen = new Set();
  const out = [];
  evs.forEach((ev) => {
    if (ev.groupId) {
      if (seen.has(ev.groupId)) return;
      seen.add(ev.groupId);
      const members = evs.filter((x) => x.groupId === ev.groupId);
      out.push({ ...ev, __groupCount: members.length, __groupCapacity: ev.capacity || members.length });
    } else {
      out.push(ev);
    }
  });
  return out;
}

function periodsPerMonth(frequency) {
  if (frequency === "weekly") return 52 / 12;
  if (frequency === "biweekly") return 26 / 12;
  return 1; // monthly
}

function depositForService(service, price) {
  if (!service || !service.depositType || service.depositType === "none") return 0;
  if (service.depositType === "fixed") return Number(service.depositValue || 0);
  if (service.depositType === "percent") return Math.round(Number(price || 0) * (Number(service.depositValue || 0) / 100) * 100) / 100;
  return 0;
}

function bookingTotal(b) {
  const addOnsTotal = (b.addOns || []).reduce((s, a) => s + Number(a.price || 0), 0);
  return Number(b.price || 0) + addOnsTotal;
}

function netDue(b) {
  const deposit = b.depositPaid ? Number(b.depositRequired || 0) : 0;
  return bookingTotal(b) - deposit;
}

function eventLabel(ev, data) {
  const job = data.jobs.find((j) => j.id === ev.jobId);
  if (ev.kind === "booking") {
    const client = data.clients.find((c) => c.id === ev.clientId);
    const service = data.services.find((s) => s.id === ev.serviceId);
    return `${client?.name || "Client"} — ${service?.name || "Session"}`;
  }
  return `${job?.name || "Shift"} shift`;
}
function eventEndMs(ev) {
  return new Date(`${ev.date}T${ev.time}:00`).getTime() + ev.duration * 60000;
}

/* ---------------- app shell ---------------- */

export default function WorkOS() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saveError, setSaveError] = useState(false);
  const [tab, setTab] = useState("dashboard");
  const [gigJobId, setGigJobId] = useState(null); // active job for Clients/Catalog/Invoices tabs

  useEffect(() => {
    (async () => {
      try {
        const res = await window.storage.get(STORAGE_KEY);
        if (res && res.value) {
          const parsed = JSON.parse(res.value);
          setData({ availability: [], requests: [], groups: [], courses: [], enrollments: [], ...parsed, settings: { autoComplete: false, completionBufferMinutes: 15, ...(parsed.settings || {}) } });
        } else {
          const seed = seedData();
          setData(seed);
          await window.storage.set(STORAGE_KEY, JSON.stringify(seed));
        }
      } catch (e) {
        const seed = seedData();
        setData(seed);
        try { await window.storage.set(STORAGE_KEY, JSON.stringify(seed)); } catch (e2) {}
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!data) return;
    const gigJobsNow = data.jobs.filter((j) => j.type === "gig");
    if (!gigJobId || !gigJobsNow.some((j) => j.id === gigJobId)) {
      setGigJobId(gigJobsNow[0]?.id || null);
    }
  }, [data]);

  const persist = async (next) => {
    setData(next);
    try {
      const r = await window.storage.set(STORAGE_KEY, JSON.stringify(next));
      setSaveError(!r);
    } catch (e) {
      setSaveError(true);
    }
  };

  /* ---- completion notifications ---- */
  const [nowTick, setNowTick] = useState(Date.now());
  const [toasts, setToasts] = useState([]);
  const toastedIds = useRef(new Set());
  const autoCompleteSkip = useRef(new Set());

  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const bufferMs = (data?.settings?.completionBufferMinutes ?? 15) * 60000;

  const dueEvents = useMemo(() => {
    if (!data) return [];
    const all = [
      ...data.bookings.filter((b) => b.status === "scheduled").map((b) => ({ ...b, kind: "booking" })),
      ...data.shifts.filter((s) => s.status === "scheduled").map((s) => ({ ...s, kind: "shift" })),
    ];
    return all.filter((ev) => nowTick - eventEndMs(ev) >= bufferMs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.bookings, data?.shifts, nowTick, bufferMs]);

  const buildRebookToast = (b) => ({
    id: uid(), kind: "rebook", clientId: b.clientId, jobId: b.jobId, serviceId: b.serviceId,
    provider: b.provider, price: b.price, isOnline: b.isOnline, meetingLink: b.meetingLink,
    duration: b.duration, suggestedDate: addDays(b.date, 7), suggestedTime: b.time,
    text: `${eventLabel({ ...b, kind: "booking" }, data)} — same time next week?`,
  });

  const resolveEvent = (id, kind, status) => {
    if (!data) return;
    autoCompleteSkip.current.delete(id);
    const prevItem = (kind === "booking" ? data.bookings : data.shifts).find((x) => x.id === id);
    const b = kind === "booking" ? prevItem : null;
    if (kind === "booking") persist({ ...data, bookings: data.bookings.map((x) => (x.id === id ? { ...x, status } : x)) });
    else persist({ ...data, shifts: data.shifts.map((s) => (s.id === id ? { ...s, status } : s)) });
    setToasts((cur) => cur.filter((t) => t.eventId !== id));
    if (prevItem) {
      const label = eventLabel({ ...prevItem, kind }, data);
      setToasts((cur) => [...cur, {
        id: uid(), kind: "undo", eventId: id, eventKind: kind, prevStatus: prevItem.status || "scheduled",
        text: `${label} marked ${status === "completed" ? "completed" : "no-show"}`,
      }]);
    }
    if (b && status === "completed" && !b.groupId) {
      setToasts((cur) => [...cur, buildRebookToast(b)]);
    }
  };
  const resolveGroupEvent = (groupId, status) => {
    if (!data) return;
    const affected = data.bookings.filter((b) => b.groupId === groupId && b.status === "scheduled");
    if (affected.length === 0) return;
    const affectedIds = affected.map((b) => b.id);
    affectedIds.forEach((id) => autoCompleteSkip.current.delete(id));
    persist({ ...data, bookings: data.bookings.map((b) => (affectedIds.includes(b.id) ? { ...b, status } : b)) });
    setToasts((cur) => cur.filter((t) => t.groupId !== groupId));
    const label = eventLabel({ ...affected[0], kind: "booking" }, data);
    setToasts((cur) => [...cur, {
      id: uid(), kind: "undo", undoScope: "group", bookingIds: affectedIds,
      text: `${label} — ${affectedIds.length} attendees marked ${status === "completed" ? "completed" : "no-show"}`,
    }]);
  };
  const undoResolve = (toast) => {
    if (!data) return;
    if (toast.undoScope === "group") {
      persist({ ...data, bookings: data.bookings.map((b) => (toast.bookingIds.includes(b.id) ? { ...b, status: "scheduled" } : b)) });
      toast.bookingIds.forEach((id) => autoCompleteSkip.current.add(id));
    } else if (toast.eventKind === "booking") {
      persist({ ...data, bookings: data.bookings.map((b) => (b.id === toast.eventId ? { ...b, status: toast.prevStatus } : b)) });
      if (toast.prevStatus === "scheduled") autoCompleteSkip.current.add(toast.eventId);
    } else {
      persist({ ...data, shifts: data.shifts.map((s) => (s.id === toast.eventId ? { ...s, status: toast.prevStatus } : s)) });
      if (toast.prevStatus === "scheduled") autoCompleteSkip.current.add(toast.eventId);
    }
    setToasts((cur) => cur.filter((t) => t.id !== toast.id));
  };
  const dismissToast = (toastId) => setToasts((cur) => cur.filter((t) => t.id !== toastId));
  const quickRebook = (toast) => {
    if (!data) return;
    const newBooking = {
      id: uid(), jobId: toast.jobId, clientId: toast.clientId, serviceId: toast.serviceId,
      date: toast.suggestedDate, time: toast.suggestedTime, duration: toast.duration, provider: toast.provider,
      status: "scheduled", price: toast.price, notes: "", clientPackageId: null, invoiced: false,
      seriesId: null, isOnline: toast.isOnline, meetingLink: toast.meetingLink, groupId: null, capacity: null, addOns: [],
    };
    persist({ ...data, bookings: [...data.bookings, newBooking] });
    setToasts((cur) => cur.filter((t) => t.id !== toast.id).concat([{ id: uid(), kind: "info", text: `Booked for ${fmtDate(toast.suggestedDate)}` }]));
  };

  // auto-complete: silently mark due events completed, show a quiet FYI toast (one per group class, not one per attendee)
  useEffect(() => {
    if (!data || !data.settings?.autoComplete || dueEvents.length === 0) return;
    const eligible = dueEvents.filter((e) => !autoCompleteSkip.current.has(e.id));
    if (eligible.length === 0) return;
    const bookingIds = new Set(eligible.filter((e) => e.kind === "booking").map((e) => e.id));
    const shiftIds = new Set(eligible.filter((e) => e.kind === "shift").map((e) => e.id));
    persist({
      ...data,
      bookings: data.bookings.map((b) => (bookingIds.has(b.id) ? { ...b, status: "completed" } : b)),
      shifts: data.shifts.map((s) => (shiftIds.has(s.id) ? { ...s, status: "completed" } : s)),
    });
    const collapsed = collapseGroups(eligible);
    const rebookToasts = eligible.filter((e) => e.kind === "booking" && !e.groupId).map((b) => buildRebookToast(b));
    const undoToasts = collapsed.map((e) => (
      e.groupId
        ? { id: uid(), kind: "undo", undoScope: "group", bookingIds: eligible.filter((x) => x.groupId === e.groupId).map((x) => x.id), text: `Auto-completed: ${eventLabel(e, data)} (${e.__groupCount} attendees)` }
        : { id: uid(), kind: "undo", eventId: e.id, eventKind: e.kind, prevStatus: "scheduled", text: `Auto-completed: ${eventLabel(e, data)}` }
    ));
    setToasts((cur) => [...cur, ...undoToasts, ...rebookToasts]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dueEvents, data?.settings?.autoComplete]);

  // manual mode: pop a confirm toast the first time an event (or group class) becomes due
  useEffect(() => {
    if (!data || data.settings?.autoComplete) return;
    const collapsed = collapseGroups(dueEvents);
    const fresh = collapsed.filter((e) => !toastedIds.current.has(e.groupId ? `group:${e.groupId}` : e.id));
    if (fresh.length === 0) return;
    fresh.forEach((e) => toastedIds.current.add(e.groupId ? `group:${e.groupId}` : e.id));
    setToasts((cur) => [...cur, ...fresh.map((e) => (
      e.groupId
        ? { id: uid(), groupId: e.groupId, kind: "confirm-group", text: `${eventLabel(e, data)} — ${e.__groupCount} attendees` }
        : { id: e.id, eventId: e.id, eventKind: e.kind, kind: "confirm", text: eventLabel(e, data) }
    ))]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dueEvents, data?.settings?.autoComplete]);

  const setAutoComplete = (val) => persist({ ...data, settings: { ...data.settings, autoComplete: val } });
  const setBufferMinutes = (val) => persist({ ...data, settings: { ...data.settings, completionBufferMinutes: Number(val) } });
  const [confirmingReset, setConfirmingReset] = useState(false);

  if (loading || !data) {
    return <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500">Loading…</div>;
  }

  const gigJobs = data.jobs.filter((j) => j.type === "gig");

  const TABS = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "calendar", label: "Calendar", icon: CalendarDays },
    { id: "sessions", label: "Sessions", icon: ClipboardList },
    { id: "jobs", label: "Jobs", icon: Briefcase },
    { id: "clients", label: "Clients", icon: Users },
    { id: "catalog", label: "Services & Packages", icon: Package },
    { id: "invoices", label: "Invoices", icon: Receipt },
    { id: "expenses", label: "Expenses", icon: Wallet },
  ];

  const resetToDemoData = async () => {
    const seed = seedData();
    setData(seed);
    try {
      const r = await window.storage.set(STORAGE_KEY, JSON.stringify(seed));
      setSaveError(!r);
    } catch (e) {
      setSaveError(true);
    }
    setConfirmingReset(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans">
      <div className="border-b border-slate-200 bg-slate-900 text-white">
        <div className="max-w-6xl mx-auto px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex gap-1">
              {data.jobs.slice(0, 4).map((j) => <span key={j.id} className={`w-2.5 h-2.5 rounded-full inline-block ${colorForJob(j).dot}`} />)}
            </div>
            <span className="font-semibold tracking-tight text-lg ml-1">Work OS</span>
          </div>
          <div className="flex items-center gap-3">
            {saveError && <div className="flex items-center gap-1.5 text-xs text-amber-300"><AlertCircle size={14} /> Changes aren't saving</div>}
            {confirmingReset ? (
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-amber-300">Clear everything & reload demo data?</span>
                <button onClick={resetToDemoData} className="bg-rose-600 text-white px-2 py-1 rounded-md font-medium">Yes, reset</button>
                <button onClick={() => setConfirmingReset(false)} className="text-slate-300 px-2 py-1">Cancel</button>
              </div>
            ) : (
              <button onClick={() => setConfirmingReset(true)} className="text-xs text-slate-400 hover:text-white underline underline-offset-2">Reset demo data</button>
            )}
            <NotificationBell data={data} dueEvents={dueEvents} onResolve={resolveEvent} onResolveGroup={resolveGroupEvent} onSetAutoComplete={setAutoComplete} onSetBuffer={setBufferMinutes} />
          </div>
        </div>
        <div className="max-w-6xl mx-auto px-5 flex gap-1 overflow-x-auto">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button key={t.id} onClick={() => setTab(t.id)} className={`flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap ${active ? "border-white text-white" : "border-transparent text-slate-400 hover:text-slate-200"}`}>
                <Icon size={15} /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-5 py-6">
        {tab === "dashboard" && <Dashboard data={data} />}
        {tab === "calendar" && <CalendarTab data={data} persist={persist} />}
        {tab === "sessions" && <SessionsTab data={data} persist={persist} gigJobs={gigJobs} gigJobId={gigJobId} setGigJobId={setGigJobId} />}
        {tab === "jobs" && <Jobs data={data} persist={persist} />}
        {tab === "clients" && <ClientsTab data={data} persist={persist} gigJobs={gigJobs} gigJobId={gigJobId} setGigJobId={setGigJobId} />}
        {tab === "catalog" && <CatalogTab data={data} persist={persist} gigJobs={gigJobs} gigJobId={gigJobId} setGigJobId={setGigJobId} />}
        {tab === "invoices" && <InvoicesTab data={data} persist={persist} gigJobs={gigJobs} gigJobId={gigJobId} setGigJobId={setGigJobId} />}
        {tab === "expenses" && <ExpensesTab data={data} persist={persist} />}
      </div>

      <ToastStack toasts={toasts} onResolve={resolveEvent} onResolveGroup={resolveGroupEvent} onRebook={quickRebook} onDismiss={dismissToast} onUndo={undoResolve} />
    </div>
  );
}

function ToastStack({ toasts, onResolve, onResolveGroup, onRebook, onDismiss, onUndo }) {
  if (toasts.length === 0) return null;
  const visible = toasts.slice(-4);
  return (
    <div className="fixed bottom-4 right-4 space-y-2 z-[60] w-80">
      {visible.map((t) => (
        <ToastItem key={t.id} toast={t} onResolve={onResolve} onResolveGroup={onResolveGroup} onRebook={onRebook} onDismiss={onDismiss} onUndo={onUndo} />
      ))}
    </div>
  );
}

const TOAST_AUTO_DISMISS_MS = { info: 6000, undo: 8000, rebook: 12000, confirm: 15000, "confirm-group": 15000 };

function ToastItem({ toast, onResolve, onResolveGroup, onRebook, onDismiss, onUndo }) {
  useEffect(() => {
    const duration = TOAST_AUTO_DISMISS_MS[toast.kind];
    if (!duration) return;
    const timer = setTimeout(() => onDismiss(toast.id), duration);
    return () => clearTimeout(timer);
  }, [toast.id]);

  if (toast.kind === "info") {
    return (
      <div className="bg-slate-900 text-white text-sm rounded-xl shadow-lg px-4 py-3 flex items-center gap-2">
        <Check size={14} className="text-emerald-400 shrink-0" />
        <span className="flex-1">{toast.text}</span>
        <button onClick={() => onDismiss(toast.id)} className="text-slate-400 hover:text-white"><X size={14} /></button>
      </div>
    );
  }
  if (toast.kind === "undo") {
    return (
      <div className="bg-slate-900 text-white text-sm rounded-xl shadow-lg px-4 py-3 flex items-center gap-2">
        <Check size={14} className="text-emerald-400 shrink-0" />
        <span className="flex-1">{toast.text}</span>
        <button onClick={() => onUndo(toast)} className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 underline shrink-0">Undo</button>
        <button onClick={() => onDismiss(toast.id)} className="text-slate-400 hover:text-white shrink-0"><X size={14} /></button>
      </div>
    );
  }
  if (toast.kind === "confirm-group") {
    return (
      <div className="bg-white border border-slate-200 rounded-xl shadow-lg px-4 py-3">
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="text-sm font-medium text-slate-800 flex items-center gap-1.5"><Users2 size={13} /> Did this class happen? <span className="block text-xs font-normal text-slate-500 mt-0.5 w-full">{toast.text}</span></div>
          <button onClick={() => onDismiss(toast.id)} className="text-slate-400 hover:text-slate-700 shrink-0"><X size={14} /></button>
        </div>
        <div className="flex gap-2">
          <button onClick={() => onResolveGroup(toast.groupId, "completed")} className="flex-1 text-xs font-medium bg-emerald-600 text-white rounded-lg py-1.5 hover:bg-emerald-700">Mark all completed</button>
          <button onClick={() => onDismiss(toast.id)} className="flex-1 text-xs font-medium border border-slate-200 rounded-lg py-1.5 hover:bg-slate-50">Review individually</button>
        </div>
      </div>
    );
  }
  if (toast.kind === "rebook") {
    return (
      <div className="bg-white border border-slate-200 rounded-xl shadow-lg px-4 py-3">
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="text-sm font-medium text-slate-800">Rebook? <span className="block text-xs font-normal text-slate-500 mt-0.5">{toast.text}</span></div>
          <button onClick={() => onDismiss(toast.id)} className="text-slate-400 hover:text-slate-700 shrink-0"><X size={14} /></button>
        </div>
        <div className="flex gap-2">
          <button onClick={() => onRebook(toast)} className="flex-1 text-xs font-medium bg-slate-900 text-white rounded-lg py-1.5 hover:bg-slate-800">Book it</button>
          <button onClick={() => onDismiss(toast.id)} className="flex-1 text-xs font-medium border border-slate-200 rounded-lg py-1.5 hover:bg-slate-50">Not now</button>
        </div>
      </div>
    );
  }
  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-lg px-4 py-3">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="text-sm font-medium text-slate-800">Did this happen? <span className="block text-xs font-normal text-slate-500 mt-0.5">{toast.text}</span></div>
        <button onClick={() => onDismiss(toast.id)} className="text-slate-400 hover:text-slate-700 shrink-0"><X size={14} /></button>
      </div>
      <div className="flex gap-2">
        <button onClick={() => onResolve(toast.eventId, toast.eventKind, "completed")} className="flex-1 text-xs font-medium bg-emerald-600 text-white rounded-lg py-1.5 hover:bg-emerald-700">Mark completed</button>
        <button onClick={() => onResolve(toast.eventId, toast.eventKind, "no-show")} className="flex-1 text-xs font-medium border border-slate-200 rounded-lg py-1.5 hover:bg-slate-50">No-show</button>
      </div>
    </div>
  );
}

function NotificationBell({ data, dueEvents, onResolve, onResolveGroup, onSetAutoComplete, onSetBuffer }) {
  const [open, setOpen] = useState(false);
  const collapsed = collapseGroups(dueEvents);
  const count = collapsed.length;
  return (
    <div className="relative">
      <button onClick={() => setOpen((v) => !v)} className="relative p-1.5 hover:bg-white/10 rounded-lg text-slate-200">
        <Bell size={18} />
        {count > 0 && <span className="absolute -top-0.5 -right-0.5 bg-rose-500 text-white text-[10px] rounded-full w-4 h-4 flex items-center justify-center">{count}</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-lg p-4 z-50 text-slate-900">
            <h4 className="text-sm font-semibold mb-2">Pending confirmation</h4>
            {collapsed.length === 0 ? (
              <p className="text-xs text-slate-400 mb-3">Nothing waiting — you're all caught up.</p>
            ) : (
              <div className="space-y-2 mb-3 max-h-64 overflow-y-auto">
                {collapsed.map((ev) => (
                  <div key={ev.groupId || ev.id} className="border border-slate-100 rounded-lg px-3 py-2">
                    <div className="text-xs font-medium text-slate-700 flex items-center gap-1">{ev.groupId && <Users2 size={11} />} {eventLabel(ev, data)}{ev.groupId && ` (${ev.__groupCount} attendees)`}</div>
                    <div className="text-[11px] text-slate-400 mb-1.5">{fmtDate(ev.date)} at {ev.time}</div>
                    <div className="flex gap-1.5">
                      {ev.groupId ? (
                        <button onClick={() => onResolveGroup(ev.groupId, "completed")} className="flex-1 text-[11px] font-medium bg-emerald-600 text-white rounded-md py-1 hover:bg-emerald-700">Mark all completed</button>
                      ) : (
                        <>
                          <button onClick={() => onResolve(ev.id, ev.kind, "completed")} className="flex-1 text-[11px] font-medium bg-emerald-600 text-white rounded-md py-1 hover:bg-emerald-700">Completed</button>
                          <button onClick={() => onResolve(ev.id, ev.kind, "no-show")} className="flex-1 text-[11px] font-medium border border-slate-200 rounded-md py-1 hover:bg-slate-50">No-show</button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="border-t border-slate-100 pt-3">
              <label className="flex items-center gap-2 text-xs text-slate-700 mb-2 cursor-pointer">
                <input type="checkbox" checked={data.settings?.autoComplete || false} onChange={(e) => onSetAutoComplete(e.target.checked)} />
                Auto-complete instead of asking
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-500">
                Prompt
                <input type="number" min="1" className="w-14 border border-slate-200 rounded-md px-1.5 py-0.5 text-xs" value={data.settings?.completionBufferMinutes ?? 15} onChange={(e) => onSetBuffer(e.target.value)} />
                min after it ends
              </label>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ---------------- shared UI bits ---------------- */

function JobBadge({ job }) {
  if (!job) return <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">General</span>;
  const c = colorForJob(job);
  return <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${c.bg} ${c.text}`}><span className={`w-1.5 h-1.5 rounded-full ${c.dot}`} />{job.name}</span>;
}

function Modal({ title, onClose, children, wide }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("keydown", onKey); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="fixed inset-0 z-50">
      <div
        className={`absolute inset-0 bg-slate-900/30 transition-opacity duration-200 ${mounted ? "opacity-100" : "opacity-0"}`}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`absolute inset-y-0 right-0 bg-white shadow-2xl overflow-y-auto transition-transform duration-200 ease-out w-full ${wide ? "max-w-xl" : "max-w-md"} ${mounted ? "translate-x-0" : "translate-x-full"}`}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <h3 className="font-semibold text-slate-900">{title}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 focus:outline-none focus:ring-2 focus:ring-slate-300 rounded-md p-1">
            <X size={18} />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
function Field({ label, children }) {
  return <label className="block mb-3"><span className="block text-xs font-medium text-slate-500 mb-1">{label}</span>{children}</label>;
}
const inputCls = "w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900";
function EmptyState({ text, cta, onClick }) {
  return (
    <div className="text-center py-16 text-slate-400 border border-dashed border-slate-200 rounded-xl">
      <p className="mb-3">{text}</p>
      {cta && <button onClick={onClick} className="text-sm font-medium text-slate-900 underline underline-offset-2">{cta}</button>}
    </div>
  );
}
function DonutChart({ segments, size = 160, thickness = 26 }) {
  const total = segments.reduce((s, seg) => s + seg.value, 0);
  const radius = (size - thickness) / 2;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;

  let cumulative = 0;
  const arcs = segments.filter((s) => s.value > 0).map((seg) => {
    const fraction = total > 0 ? seg.value / total : 0;
    const dash = fraction * circumference;
    const rotation = total > 0 ? (cumulative / total) * 360 - 90 : -90;
    cumulative += seg.value;
    return { ...seg, dash, fraction, rotation };
  });

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {arcs.length === 0 ? (
        <circle cx={center} cy={center} r={radius} fill="none" stroke="#e2e8f0" strokeWidth={thickness} />
      ) : (
        arcs.map((a, i) => (
          <circle
            key={i}
            cx={center} cy={center} r={radius}
            fill="none"
            stroke={a.hex}
            strokeWidth={thickness}
            strokeDasharray={`${a.dash} ${circumference - a.dash}`}
            transform={`rotate(${a.rotation} ${center} ${center})`}
            strokeLinecap={arcs.length > 1 ? "butt" : "round"}
          />
        ))
      )}
    </svg>
  );
}

function StatCard({ label, value, sub, icon: Icon, variant = "primary" }) {
  const muted = variant === "muted";
  return (
    <div className={muted ? "bg-slate-50 rounded-xl border border-dashed border-slate-200 p-5" : "bg-white rounded-xl border border-slate-200 p-5"}>
      <div className="flex items-center justify-between mb-2"><span className="text-xs font-medium text-slate-500">{label}</span><Icon size={15} className="text-slate-300" /></div>
      <div className={muted ? "text-xl font-semibold text-slate-500" : "text-2xl font-semibold text-slate-900"}>{value}</div>
      {sub && <div className="text-xs text-slate-400 mt-0.5">{sub}</div>}
    </div>
  );
}
function StatusPill({ status }) {
  const map = { scheduled: "bg-blue-50 text-blue-700", completed: "bg-emerald-50 text-emerald-700", cancelled: "bg-slate-100 text-slate-500", "no-show": "bg-red-50 text-red-700" };
  return <span className={`text-xs font-medium px-2 py-0.5 rounded-full capitalize ${map[status] || "bg-slate-100"}`}>{status}</span>;
}

/* ---------------- dashboard ---------------- */

function Dashboard({ data }) {
  const today = todayStr();
  const thisMonth = today.slice(0, 7);
  const jobById = (id) => data.jobs.find((j) => j.id === id);

  const paychecksThisMonth = data.paychecks.filter((p) => p.date.startsWith(thisMonth));
  const shiftEarnings = (s) => {
    const job = jobById(s.jobId);
    const rate = job?.hourly?.rate || 0;
    return (s.duration / 60) * rate + Number(s.tips || 0);
  };
  const shiftsThisMonth = data.shifts.filter((s) => s.date.startsWith(thisMonth) && s.status === "completed");
  const bookingsThisMonth = data.bookings.filter((b) => b.date.startsWith(thisMonth) && b.status === "completed");
  const scheduledShiftsThisMonth = data.shifts.filter((s) => s.date.startsWith(thisMonth) && s.status === "scheduled");
  const scheduledBookingsThisMonth = data.bookings.filter((b) => b.date.startsWith(thisMonth) && b.status === "scheduled");

  const incomeByJob = data.jobs.map((job) => {
    let total = 0;
    if (job.type === "salaried") total = paychecksThisMonth.filter((p) => p.jobId === job.id).reduce((s, p) => s + Number(p.amount), 0);
    if (job.type === "hourly") total = shiftsThisMonth.filter((s) => s.jobId === job.id).reduce((s, sh) => s + shiftEarnings(sh), 0);
    if (job.type === "gig") total = bookingsThisMonth.filter((b) => b.jobId === job.id).reduce((s, b) => s + bookingTotal(b), 0);
    return { job, total };
  });
  const totalIncome = incomeByJob.reduce((s, r) => s + r.total, 0);

  // Estimated income this month: actual (completed) + everything still scheduled to happen.
  // Salaried has no per-shift wage to project from, so it's estimated from pay frequency instead.
  const estimatedIncomeByJob = data.jobs.map((job) => {
    let estimated = 0;
    if (job.type === "salaried") {
      estimated = Number(job.salary?.amount || 0) * periodsPerMonth(job.salary?.frequency);
    } else if (job.type === "hourly") {
      const actual = shiftsThisMonth.filter((s) => s.jobId === job.id).reduce((s, sh) => s + shiftEarnings(sh), 0);
      const scheduled = scheduledShiftsThisMonth.filter((s) => s.jobId === job.id).reduce((s, sh) => s + (sh.duration / 60) * (job.hourly?.rate || 0), 0);
      estimated = actual + scheduled;
    } else if (job.type === "gig") {
      const actual = bookingsThisMonth.filter((b) => b.jobId === job.id).reduce((s, b) => s + bookingTotal(b), 0);
      const scheduled = scheduledBookingsThisMonth.filter((b) => b.jobId === job.id).reduce((s, b) => s + bookingTotal(b), 0);
      estimated = actual + scheduled;
    }
    return { job, estimated };
  });
  const totalEstimatedIncome = estimatedIncomeByJob.reduce((s, r) => s + r.estimated, 0);
  const maxIncome = Math.max(1, ...incomeByJob.map((r) => r.total), ...estimatedIncomeByJob.map((r) => r.estimated));

  const expensesThisMonth = data.expenses.filter((e) => e.date.startsWith(thisMonth)).reduce((s, e) => s + Number(e.amount), 0);
  const net = totalIncome - expensesThisMonth;

  const upcomingExpenses = data.expenses.filter((e) => e.date > today && e.date <= addDays(today, 30)).sort((a, b) => a.date.localeCompare(b.date));

  const unpaidInvoices = data.invoices.filter((i) => i.status === "unpaid");
  const outstanding = unpaidInvoices.reduce((s, i) => s + Number(i.total), 0);

  const upcomingBookings = data.bookings.filter((b) => b.date >= today && b.date <= addDays(today, 7) && b.status === "scheduled").map((b) => ({ ...b, kind: "booking" }));
  const upcomingShifts = data.shifts.filter((s) => s.date >= today && s.date <= addDays(today, 7) && s.status === "scheduled").map((s) => ({ ...s, kind: "shift" }));
  const upcoming = [...upcomingBookings, ...upcomingShifts].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(0, 8);

  const clientById = (id) => data.clients.find((c) => c.id === id);
  const serviceById = (id) => data.services.find((s) => s.id === id);

  return (
    <div>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
        <StatCard label="Income this month" value={fmtMoney(totalIncome)} sub="completed only" icon={DollarSign} />
        <StatCard label="Estimated (scheduled)" value={fmtMoney(totalEstimatedIncome)} sub="if everything on the books happens" icon={CalendarDays} variant="muted" />
        <StatCard label="Expenses this month" value={fmtMoney(expensesThisMonth)} icon={Wallet} />
        <StatCard label="Net" value={fmtMoney(net)} sub={net >= 0 ? "You're ahead" : "Spending more than earning"} icon={TrendingIcon(net)} />
        <StatCard label="Outstanding invoices" value={fmtMoney(outstanding)} sub={`${unpaidInvoices.length} unpaid`} icon={Receipt} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <h3 className="font-semibold mb-4 text-sm text-slate-700">Upcoming (next 7 days)</h3>
            {upcoming.length === 0 ? (
              <EmptyState text="Nothing scheduled in the next week." />
            ) : (
              <div className="space-y-2">
                {upcoming.map((ev) => {
                  const job = jobById(ev.jobId);
                  const c = colorForJob(job);
                  const title = ev.kind === "booking"
                    ? `${clientById(ev.clientId)?.name || "Client"} — ${serviceById(ev.serviceId)?.name || "Session"}`
                    : `${job?.name || "Shift"}`;
                  return (
                    <div key={ev.id} className={`flex items-center gap-3 border-l-4 ${c.border} bg-slate-50 rounded-r-lg px-3 py-2.5`}>
                      <div className="text-sm font-semibold text-slate-700 w-24">{fmtDate(ev.date)}<div className="text-xs font-normal text-slate-400">{ev.time}</div></div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium truncate">{title}</div>
                        <JobBadge job={job} />
                      </div>
                      <StatusPill status={ev.status} />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <h3 className="font-semibold mb-4 text-sm text-slate-700">Upcoming expenses (next 30 days)</h3>
            {upcomingExpenses.length === 0 ? (
              <EmptyState text="No upcoming expenses logged." />
            ) : (
              <div className="space-y-2">
                {upcomingExpenses.map((e) => (
                  <div key={e.id} className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-700">{e.description}</span>
                      <JobBadge job={jobById(e.jobId)} />
                    </div>
                    <span className="text-slate-500">{fmtDate(e.date)} · {fmtMoney(e.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h3 className="font-semibold mb-1 text-sm text-slate-700">Estimated income by job</h3>
          <p className="text-xs text-slate-400 mb-4">Share of this month's estimated total, if everything scheduled happens.</p>
          {totalEstimatedIncome === 0 ? (
            <EmptyState text="Nothing estimated yet this month." />
          ) : (
            <div className="flex items-center gap-5">
              <DonutChart segments={estimatedIncomeByJob.filter((r) => r.estimated > 0).map((r) => ({ value: r.estimated, hex: colorForJob(r.job).hex }))} />
              <div className="flex-1 space-y-2 min-w-0">
                {estimatedIncomeByJob.filter((r) => r.estimated > 0).sort((a, b) => b.estimated - a.estimated).map(({ job, estimated }) => {
                  const c = colorForJob(job);
                  const pct = totalEstimatedIncome > 0 ? Math.round((estimated / totalEstimatedIncome) * 100) : 0;
                  return (
                    <div key={job.id} className="flex items-center gap-2 text-xs">
                      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${c.dot}`} />
                      <span className="font-medium text-slate-600 truncate flex-1">{job.name}</span>
                      <span className="text-slate-400">{pct}%</span>
                      <span className="text-slate-500 w-16 text-right">{fmtMoney(estimated)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h3 className="font-semibold mb-1 text-sm text-slate-700">Income by job (this month)</h3>
          <p className="text-xs text-slate-400 mb-4">Solid = completed so far. Light track = estimated if everything scheduled happens.</p>
          <div className="space-y-3">
            {incomeByJob.map(({ job, total }) => {
              const c = colorForJob(job);
              const estimated = estimatedIncomeByJob.find((r) => r.job.id === job.id)?.estimated || 0;
              return (
                <div key={job.id}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-slate-600">{job.name}</span>
                    <span className="text-slate-500">{fmtMoney(total)} <span className="text-slate-300">/ est. {fmtMoney(estimated)}</span></span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden relative">
                    <div className={`absolute inset-y-0 left-0 ${c.dot} opacity-25 rounded-full`} style={{ width: `${(estimated / maxIncome) * 100}%` }} />
                    <div className={`absolute inset-y-0 left-0 h-full ${c.dot} rounded-full`} style={{ width: `${(total / maxIncome) * 100}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
function TrendingIcon(net) { return DollarSign; }

/* ---------------- calendar (unified: bookings + shifts) ---------------- */

function CalendarTab({ data, persist }) {
  const [editing, setEditing] = useState(null); // "new" | event | { prefillDate, prefillTime }
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [viewingGroupId, setViewingGroupId] = useState(null);
  const [viewMode, setViewMode] = useState("week"); // 'day' | 'week' | 'month'
  const [anchor, setAnchor] = useState(todayStr());
  const [showFilters, setShowFilters] = useState(false);
  const [showRequestForm, setShowRequestForm] = useState(false);

  const [jobFilter, setJobFilter] = useState(null); // null = all jobs; else array of job ids
  const [statusFilter, setStatusFilter] = useState(["scheduled", "completed", "no-show"]); // cancelled hidden by default
  const [kindFilter, setKindFilter] = useState(["booking", "shift"]);
  const [onlineOnly, setOnlineOnly] = useState(false);

  const activeJobIds = jobFilter === null ? data.jobs.map((j) => j.id) : jobFilter;

  const events = useMemo(() => [
    ...data.bookings.map((b) => ({ ...b, kind: "booking" })),
    ...data.shifts.map((s) => ({ ...s, kind: "shift" })),
  ], [data.bookings, data.shifts]);

  const filteredEvents = useMemo(() => events.filter((ev) =>
    activeJobIds.includes(ev.jobId) &&
    statusFilter.includes(ev.status) &&
    kindFilter.includes(ev.kind) &&
    (!onlineOnly || ev.isOnline)
  ), [events, activeJobIds, statusFilter, kindFilter, onlineOnly]);

  const saveEvent = (result) => {
    if (result.__series) {
      const { kind, instances } = result;
      if (kind === "booking") persist({ ...data, bookings: [...data.bookings, ...instances] });
      else persist({ ...data, shifts: [...data.shifts, ...instances] });
    } else {
      const { kind, ...ev } = result;
      if (kind === "booking") {
        const exists = data.bookings.some((b) => b.id === ev.id);
        const bookings = exists ? data.bookings.map((b) => (b.id === ev.id ? ev : b)) : [...data.bookings, ev];
        persist({ ...data, bookings });
      } else {
        const exists = data.shifts.some((s) => s.id === ev.id);
        const shifts = exists ? data.shifts.map((s) => (s.id === ev.id ? ev : s)) : [...data.shifts, ev];
        persist({ ...data, shifts });
      }
    }
    setEditing(null);
  };

  const reschedule = (id, kind, date, time) => {
    if (kind === "booking") persist({ ...data, bookings: data.bookings.map((b) => (b.id === id ? { ...b, date, time } : b)) });
    else persist({ ...data, shifts: data.shifts.map((s) => (s.id === id ? { ...s, date, time } : s)) });
  };
  const rescheduleGroup = (groupId, date, time) => {
    persist({ ...data, bookings: data.bookings.map((b) => (b.groupId === groupId ? { ...b, date, time } : b)) });
  };

  const requestDelete = (ev) => {
    if (ev.seriesId) setDeleteTarget(ev);
    else if (ev.kind === "booking") persist({ ...data, bookings: data.bookings.filter((b) => b.id !== ev.id) });
    else persist({ ...data, shifts: data.shifts.filter((s) => s.id !== ev.id) });
  };
  const resolveDelete = (scope) => {
    const ev = deleteTarget;
    const arrName = ev.kind === "booking" ? "bookings" : "shifts";
    if (scope === "this") persist({ ...data, [arrName]: data[arrName].filter((x) => x.id !== ev.id) });
    else persist({ ...data, [arrName]: data[arrName].filter((x) => !(x.seriesId === ev.seriesId && x.date >= ev.date)) });
    setDeleteTarget(null);
  };

  const setAttendeeStatus = (bookingId, status) => persist({ ...data, bookings: data.bookings.map((b) => (b.id === bookingId ? { ...b, status } : b)) });
  const toggleDeposit = (bookingId) => persist({ ...data, bookings: data.bookings.map((b) => (b.id === bookingId ? { ...b, depositPaid: !b.depositPaid } : b)) });
  const removeAttendee = (bookingId) => {
    const b = data.bookings.find((x) => x.id === bookingId);
    if (b) requestDelete({ ...b, kind: "booking" });
  };
  const cancelWholeGroup = (groupId) => {
    persist({ ...data, bookings: data.bookings.filter((b) => b.groupId !== groupId) });
    setViewingGroupId(null);
  };

  const nav = (dir) => {
    if (viewMode === "day") setAnchor(addDays(anchor, dir));
    else if (viewMode === "week") setAnchor(addDays(anchor, dir * 7));
    else setAnchor(addMonths(anchor, dir));
  };

  const label = useMemo(() => {
    if (viewMode === "day") return toDate(anchor).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
    if (viewMode === "month") return toDate(anchor).toLocaleDateString(undefined, { month: "long", year: "numeric" });
    const ws = startOfWeek(anchor);
    const we = addDays(ws, 6);
    return `${toDate(ws).toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${toDate(we).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
  }, [viewMode, anchor]);

  const activeFilterCount = (jobFilter !== null ? 1 : 0) + (statusFilter.length < 4 ? 1 : 0) + (kindFilter.length < 2 ? 1 : 0) + (onlineOnly ? 1 : 0);

  return (
    <div>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <h2 className="text-sm font-semibold text-slate-700">Everything, one calendar</h2>
        <div className="flex items-center gap-2">
          <div className="relative">
            <button onClick={() => setShowFilters((v) => !v)} className={`flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg border ${activeFilterCount > 0 ? "border-slate-900 text-slate-900" : "border-slate-200 text-slate-500"}`}>
              <Tag size={14} /> Filters {activeFilterCount > 0 && <span className="bg-slate-900 text-white text-[10px] rounded-full w-4 h-4 flex items-center justify-center">{activeFilterCount}</span>}
            </button>
            {showFilters && (
              <FilterPanel
                jobs={data.jobs}
                jobFilter={jobFilter} setJobFilter={setJobFilter}
                statusFilter={statusFilter} setStatusFilter={setStatusFilter}
                kindFilter={kindFilter} setKindFilter={setKindFilter}
                onlineOnly={onlineOnly} setOnlineOnly={setOnlineOnly}
                onClose={() => setShowFilters(false)}
              />
            )}
          </div>
          <button onClick={() => setShowRequestForm(true)} className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50">
            <Users size={15} /> Log request
          </button>
          <button onClick={() => setEditing("new")} className="flex items-center gap-1.5 bg-slate-900 text-white text-sm font-medium px-3.5 py-2 rounded-lg hover:bg-slate-800">
            <Plus size={15} /> New session / shift
          </button>
        </div>
      </div>

      <RequestsPanel data={data} persist={persist} />

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 flex-wrap gap-2">
          <div className="flex items-center gap-1">
            <button onClick={() => nav(-1)} className="p-1.5 hover:bg-slate-100 rounded-md text-slate-500"><ChevronLeft size={16} /></button>
            <button onClick={() => nav(1)} className="p-1.5 hover:bg-slate-100 rounded-md text-slate-500"><ChevronRight size={16} /></button>
            <button onClick={() => setAnchor(todayStr())} className="text-xs font-medium text-slate-500 px-2 py-1 hover:bg-slate-100 rounded-md ml-1">Today</button>
            <span className="text-sm font-semibold text-slate-700 ml-2">{label}</span>
          </div>
          <div className="flex gap-1 bg-slate-50 border border-slate-200 rounded-lg p-1">
            {["day", "week", "month"].map((v) => (
              <button key={v} onClick={() => setViewMode(v)} className={`text-xs font-medium px-3 py-1.5 rounded-md capitalize ${viewMode === v ? "bg-slate-900 text-white" : "text-slate-500"}`}>{v}</button>
            ))}
          </div>
        </div>

        {viewMode === "month" ? (
          <MonthGrid data={data} events={filteredEvents} anchor={anchor} onDayClick={(d) => { setAnchor(d); setViewMode("day"); }} onGroupClick={setViewingGroupId} />
        ) : (
          <TimeGrid
            data={data}
            events={filteredEvents}
            days={viewMode === "day" ? [anchor] : Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(anchor), i))}
            onSlotClick={(date, time) => setEditing({ prefillDate: date, prefillTime: time })}
            onEventClick={setEditing}
            onReschedule={reschedule}
            onDelete={requestDelete}
            onGroupClick={setViewingGroupId}
            onGroupReschedule={rescheduleGroup}
          />
        )}
      </div>

      {viewingGroupId && (
        <GroupDetail
          groupId={viewingGroupId}
          data={data}
          onClose={() => setViewingGroupId(null)}
          onSetAttendeeStatus={setAttendeeStatus}
          onRemoveAttendee={removeAttendee}
          onCancelGroup={cancelWholeGroup}
          onReschedule={rescheduleGroup}
          onToggleDeposit={toggleDeposit}
        />
      )}

      {editing && (
        <EventForm
          event={editing === "new" || editing.prefillDate ? null : editing}
          prefill={editing && editing.prefillDate ? editing : null}
          data={data}
          onSave={saveEvent}
          onClose={() => setEditing(null)}
        />
      )}

      {deleteTarget && (
        <Modal title="Cancel this event" onClose={() => setDeleteTarget(null)}>
          <p className="text-sm text-slate-600 mb-4">This is part of a recurring series. What would you like to cancel?</p>
          <div className="space-y-2">
            <button onClick={() => resolveDelete("this")} className="w-full text-left text-sm border border-slate-200 rounded-lg px-3 py-2.5 hover:bg-slate-50">
              <span className="font-medium">Just this one</span>
              <div className="text-xs text-slate-400">{fmtDate(deleteTarget.date)} at {deleteTarget.time}</div>
            </button>
            <button onClick={() => resolveDelete("future")} className="w-full text-left text-sm border border-slate-200 rounded-lg px-3 py-2.5 hover:bg-slate-50">
              <span className="font-medium">This and all future ones</span>
              <div className="text-xs text-slate-400">Everything in this series from {fmtDate(deleteTarget.date)} onward</div>
            </button>
          </div>
        </Modal>
      )}

      {showRequestForm && (
        <RequestForm
          data={data}
          onSave={(req) => { persist({ ...data, requests: [...(data.requests || []), req] }); setShowRequestForm(false); }}
          onClose={() => setShowRequestForm(false)}
        />
      )}
    </div>
  );
}

function RequestsPanel({ data, persist }) {
  const pending = (data.requests || []).filter((r) => r.status === "pending");
  if (pending.length === 0) return null;

  const clientById = (id) => data.clients.find((c) => c.id === id);
  const jobById = (id) => data.jobs.find((j) => j.id === id);
  const serviceById = (id) => data.services.find((s) => s.id === id);

  const approve = (req) => {
    const booking = {
      id: uid(), jobId: req.jobId, clientId: req.clientId, serviceId: req.serviceId,
      date: req.requestedDate, time: req.requestedTime, duration: req.duration, provider: "",
      status: "scheduled", price: req.price, notes: req.notes || "", clientPackageId: null, invoiced: false,
      seriesId: null, isOnline: false, meetingLink: "", groupId: null, capacity: null, addOns: [],
    };
    persist({
      ...data,
      bookings: [...data.bookings, booking],
      requests: data.requests.map((r) => (r.id === req.id ? { ...r, status: "approved" } : r)),
    });
  };
  const decline = (req) => persist({ ...data, requests: data.requests.map((r) => (r.id === req.id ? { ...r, status: "declined" } : r)) });

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
      <h3 className="text-sm font-semibold text-slate-700 mb-3">Pending requests ({pending.length})</h3>
      <div className="space-y-2">
        {pending.map((req) => {
          const within = isWithinAvailability(req.jobId, req.requestedDate, req.requestedTime, req.duration, data);
          const conflict = hasScheduleConflict(req.requestedDate, req.requestedTime, req.duration, data);
          return (
            <div key={req.id} className="flex items-center gap-3 border border-slate-100 rounded-lg px-3 py-2.5 flex-wrap">
              <div className="flex-1 min-w-[200px]">
                <div className="text-sm font-medium text-slate-800">{clientById(req.clientId)?.name || "Unknown"} — {serviceById(req.serviceId)?.name || "Session"}</div>
                <div className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">{fmtDate(req.requestedDate)} at {req.requestedTime} <JobBadge job={jobById(req.jobId)} /></div>
                {req.notes && <div className="text-xs text-slate-400 mt-0.5">"{req.notes}"</div>}
              </div>
              <div className="flex gap-1.5">
                {within === false && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 whitespace-nowrap">Outside availability</span>}
                {conflict && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-red-50 text-red-700 whitespace-nowrap">Conflict</span>}
              </div>
              <div className="flex gap-2">
                <button onClick={() => approve(req)} className="text-xs font-medium bg-emerald-600 text-white px-3 py-1.5 rounded-lg hover:bg-emerald-700">Approve</button>
                <button onClick={() => decline(req)} className="text-xs font-medium border border-slate-200 px-3 py-1.5 rounded-lg hover:bg-slate-50">Decline</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RequestForm({ data, onSave, onClose }) {
  const gigJobsList = data.jobs.filter((j) => j.type === "gig");
  const [jobId, setJobId] = useState(gigJobsList[0]?.id || "");
  const clients = data.clients.filter((c) => c.jobId === jobId);
  const services = data.services.filter((s) => s.jobId === jobId);
  const [clientId, setClientId] = useState(clients[0]?.id || "");
  const [serviceId, setServiceId] = useState(services[0]?.id || "");
  const [date, setDate] = useState(todayStr());
  const [time, setTime] = useState("09:00");
  const [notes, setNotes] = useState("");

  const onJobChange = (id) => {
    setJobId(id);
    const cls = data.clients.filter((c) => c.jobId === id);
    const svcs = data.services.filter((s) => s.jobId === id);
    setClientId(cls[0]?.id || "");
    setServiceId(svcs[0]?.id || "");
  };
  const onServiceChange = (id) => setServiceId(id);

  const selectedService = services.find((s) => s.id === serviceId);
  const within = jobId && date && time ? isWithinAvailability(jobId, date, time, selectedService?.duration || 60, data) : null;

  const handleSave = () => {
    const service = services.find((s) => s.id === serviceId);
    onSave({
      id: uid(), jobId, clientId, serviceId, requestedDate: date, requestedTime: time,
      duration: service?.duration || 60, price: service?.price || 0, notes, status: "pending", createdAt: todayStr(),
    });
  };

  if (gigJobsList.length === 0) {
    return (
      <Modal title="Log a client request" onClose={onClose}>
        <EmptyState text="Requests need a 'Gig / Clients' job to attach to. Add one from the Jobs tab first." />
      </Modal>
    );
  }

  return (
    <Modal title="Log a client request" onClose={onClose}>
      <p className="text-xs text-slate-400 mb-3">Use this when a client asks for a time — by phone, text, however. Approve it to add it to the calendar for real.</p>
      <Field label="Job">
        <select className={inputCls} value={jobId} onChange={(e) => onJobChange(e.target.value)}>
          {gigJobsList.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
        </select>
      </Field>
      <Field label="Client">
        <select className={inputCls} value={clientId} onChange={(e) => setClientId(e.target.value)}>
          {clients.length === 0 && <option value="">Add a client first</option>}
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>
      <Field label="Service">
        <select className={inputCls} value={serviceId} onChange={(e) => onServiceChange(e.target.value)}>
          {services.length === 0 && <option value="">Add a service first</option>}
          {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Requested date"><input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Requested time"><input type="time" className={inputCls} value={time} onChange={(e) => setTime(e.target.value)} /></Field>
      </div>
      {within === false && (
        <div className="text-xs text-amber-700 bg-amber-50 rounded-md px-2.5 py-1.5 mb-3">This falls outside the availability you've set for this job — you can still log it, just a heads up.</div>
      )}
      <Field label="Notes"><textarea className={inputCls} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything they mentioned" /></Field>
      <button disabled={!clientId || !serviceId} onClick={handleSave} className="w-full bg-slate-900 text-white text-sm font-medium py-2.5 rounded-lg disabled:opacity-40">Log request</button>
    </Modal>
  );
}

function FilterPanel({ jobs, jobFilter, setJobFilter, statusFilter, setStatusFilter, kindFilter, setKindFilter, onlineOnly, setOnlineOnly, onClose }) {
  const activeJobIds = jobFilter === null ? jobs.map((j) => j.id) : jobFilter;
  const toggleJob = (id) => {
    const current = jobFilter === null ? jobs.map((j) => j.id) : jobFilter;
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    setJobFilter(next.length === jobs.length ? null : next);
  };
  const toggleStatus = (s) => setStatusFilter((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));
  const toggleKind = (k) => setKindFilter((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div className="absolute right-0 top-full mt-2 w-72 bg-white border border-slate-200 rounded-xl shadow-lg p-4 z-50">
        <div>
          <span className="block text-xs font-medium text-slate-500 mb-1.5">Jobs</span>
          <div className="flex flex-wrap gap-1.5">
            {jobs.map((j) => {
              const c = colorForJob(j);
              const active = activeJobIds.includes(j.id);
              return (
                <button key={j.id} onClick={() => toggleJob(j.id)} className={`text-xs font-medium px-2.5 py-1 rounded-full border ${active ? `${c.bg} ${c.text} border-transparent` : "border-slate-200 text-slate-400"}`}>{j.name}</button>
              );
            })}
          </div>
        </div>
        <div className="mt-3">
          <span className="block text-xs font-medium text-slate-500 mb-1.5">Type</span>
          <div className="flex gap-1.5">
            {[["booking", "Sessions"], ["shift", "Shifts"]].map(([k, label]) => (
              <button key={k} onClick={() => toggleKind(k)} className={`text-xs font-medium px-2.5 py-1 rounded-full border ${kindFilter.includes(k) ? "bg-slate-900 text-white border-transparent" : "border-slate-200 text-slate-400"}`}>{label}</button>
            ))}
          </div>
        </div>
        <div className="mt-3">
          <span className="block text-xs font-medium text-slate-500 mb-1.5">Status</span>
          <div className="flex flex-wrap gap-1.5">
            {["scheduled", "completed", "cancelled", "no-show"].map((s) => (
              <button key={s} onClick={() => toggleStatus(s)} className={`text-xs font-medium px-2.5 py-1 rounded-full border capitalize ${statusFilter.includes(s) ? "bg-slate-900 text-white border-transparent" : "border-slate-200 text-slate-400"}`}>{s}</button>
            ))}
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700 mt-3 cursor-pointer">
          <input type="checkbox" checked={onlineOnly} onChange={(e) => setOnlineOnly(e.target.checked)} /> Online only
        </label>
        <button onClick={() => { setJobFilter(null); setStatusFilter(["scheduled", "completed", "no-show"]); setKindFilter(["booking", "shift"]); setOnlineOnly(false); }} className="text-xs text-slate-400 hover:text-slate-700 mt-3 underline underline-offset-2">Reset filters</button>
      </div>
    </>
  );
}

function TimeGrid({ data, events, days, onSlotClick, onEventClick, onReschedule, onDelete, onGroupClick, onGroupReschedule }) {
  const slots = [];
  for (let m = SLOT_START_MIN; m < SLOT_END_MIN; m += SLOT_STEP) slots.push(m);

  const jobById = (id) => data.jobs.find((j) => j.id === id);
  const clientById = (id) => data.clients.find((c) => c.id === id);
  const serviceById = (id) => data.services.find((s) => s.id === id);

  const bySlot = useMemo(() => {
    const map = {};
    events.forEach((ev) => {
      if (ev.status === "cancelled") return;
      const key = `${ev.date}|${ev.time}`;
      map[key] = map[key] || [];
      map[key].push(ev);
    });
    return map;
  }, [events]);

  const handleDrop = (e, date, time) => {
    e.preventDefault();
    const payload = e.dataTransfer.getData("text/plain");
    if (!payload) return;
    const parts = payload.split("::");
    if (parts[1] === "group") onGroupReschedule(parts[0], date, time);
    else onReschedule(parts[0], parts[1], date, time);
  };

  const gridStyle = { gridTemplateColumns: `56px repeat(${days.length}, 1fr)` };

  return (
    <div className="overflow-x-auto">
      <div style={{ minWidth: days.length === 1 ? "360px" : "760px" }}>
        <div className="grid border-b border-slate-100" style={gridStyle}>
          <div />
          {days.map((d) => {
            const isToday = d === todayStr();
            return (
              <div key={d} className={`text-center py-2 text-xs font-medium ${isToday ? "text-slate-900" : "text-slate-400"}`}>
                {DAY_LABELS[toDate(d).getDay()]} <span className={`inline-flex items-center justify-center w-5 h-5 rounded-full ml-0.5 ${isToday ? "bg-slate-900 text-white" : ""}`}>{toDate(d).getDate()}</span>
              </div>
            );
          })}
        </div>
        <div className="max-h-[560px] overflow-y-auto">
          {slots.map((m) => (
            <div key={m} className="grid border-b border-slate-50" style={gridStyle}>
              <div className="text-[10px] text-slate-400 text-right pr-2 pt-1">{m % 60 === 0 ? minutesToTime(m) : ""}</div>
              {days.map((d) => {
                const key = `${d}|${minutesToTime(m)}`;
                const cell = collapseGroups(bySlot[key] || []);
                return (
                  <div key={key} onClick={() => cell.length === 0 && onSlotClick(d, minutesToTime(m))} onDragOver={(e) => e.preventDefault()} onDrop={(e) => handleDrop(e, d, minutesToTime(m))} className="border-l border-slate-50 min-h-[34px] px-0.5 py-0.5 hover:bg-slate-50 cursor-pointer relative">
                    {cell.map((ev) => {
                      const job = jobById(ev.jobId);
                      const c = colorForJob(job);
                      const isGroupCard = !!ev.groupId;
                      const label = isGroupCard ? `${serviceById(ev.serviceId)?.name || "Class"}` : ev.kind === "booking" ? `${clientById(ev.clientId)?.name || "Client"}` : `${job?.name || "Shift"}`;
                      const sub = isGroupCard ? `${ev.__groupCount}${ev.__groupCapacity ? `/${ev.__groupCapacity}` : ""} enrolled` : ev.kind === "booking" ? `${serviceById(ev.serviceId)?.name || ""} · ${ev.duration}m` : `Shift · ${ev.duration}m${ev.tips ? ` · $${ev.tips} tips` : ""}`;
                      return (
                        <div
                          key={isGroupCard ? ev.groupId : ev.id}
                          draggable
                          title={`${label} — ${sub}`}
                          onDragStart={(e) => e.dataTransfer.setData("text/plain", isGroupCard ? `${ev.groupId}::group` : `${ev.id}::${ev.kind}`)}
                          onClick={(e) => { e.stopPropagation(); isGroupCard ? onGroupClick(ev.groupId) : onEventClick(ev); }}
                          className={`group relative text-[11px] leading-tight rounded-md px-1.5 py-1.5 mb-1 cursor-grab active:cursor-grabbing hover:ring-2 hover:ring-offset-1 hover:ring-slate-400 ${c.bg} ${c.text}`}
                        >
                          <div className="font-semibold truncate flex items-center gap-1">
                            {isGroupCard && <Users2 size={9} />}
                            {label}
                            {ev.seriesId && <Repeat size={9} />}
                            {ev.notes && <StickyNote size={9} />}
                            {ev.isOnline && <Video size={9} />}
                            {ev.kind === "booking" && Number(ev.depositRequired) > 0 && !ev.depositPaid && <Wallet size={9} className="text-amber-200" />}
                          </div>
                          <div className="truncate opacity-80">{sub}</div>
                          {!isGroupCard && <button onClick={(e) => { e.stopPropagation(); onDelete(ev); }} className="absolute top-0.5 right-0.5 opacity-0 group-hover:opacity-100 bg-white/70 rounded p-0.5"><X size={9} /></button>}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="px-4 py-2 text-[11px] text-slate-400 border-t border-slate-100 flex items-center gap-1">
        <Repeat size={10} /> recurring · <StickyNote size={10} /> has notes · <Video size={10} /> online · <Users2 size={10} /> group · <Wallet size={10} /> deposit due · drag to reschedule
      </div>
    </div>
  );
}

function MonthGrid({ data, events, anchor, onDayClick, onGroupClick }) {
  const jobById = (id) => data.jobs.find((j) => j.id === id);
  const clientById = (id) => data.clients.find((c) => c.id === id);
  const serviceById = (id) => data.services.find((s) => s.id === id);

  const monthStart = `${anchor.slice(0, 7)}-01`;
  const gridStart = startOfWeek(monthStart);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const currentMonth = anchor.slice(0, 7);

  const byDate = useMemo(() => {
    const map = {};
    events.forEach((ev) => {
      if (ev.status === "cancelled") return;
      map[ev.date] = map[ev.date] || [];
      map[ev.date].push(ev);
    });
    Object.keys(map).forEach((d) => { map[d] = collapseGroups(map[d]).sort((a, b) => a.time.localeCompare(b.time)); });
    return map;
  }, [events]);

  return (
    <div>
      <div className="grid grid-cols-7 border-b border-slate-100">
        {DAY_LABELS.map((l) => <div key={l} className="text-center py-2 text-xs font-medium text-slate-400">{l}</div>)}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((d) => {
          const inMonth = d.slice(0, 7) === currentMonth;
          const isToday = d === todayStr();
          const dayEvents = byDate[d] || [];
          const shown = dayEvents.slice(0, 3);
          const overflow = dayEvents.length - shown.length;
          return (
            <div key={d} onClick={() => onDayClick(d)} className={`border-b border-l border-slate-50 min-h-[92px] p-1.5 cursor-pointer hover:bg-slate-50 ${inMonth ? "" : "bg-slate-50/50"}`}>
              <div className={`text-xs mb-1 w-5 h-5 flex items-center justify-center rounded-full ${isToday ? "bg-slate-900 text-white" : inMonth ? "text-slate-600" : "text-slate-300"}`}>{toDate(d).getDate()}</div>
              <div className="space-y-0.5">
                {shown.map((ev) => {
                  const job = jobById(ev.jobId);
                  const c = colorForJob(job);
                  const isGroupCard = !!ev.groupId;
                  const label = isGroupCard ? `${serviceById(ev.serviceId)?.name || "Class"} (${ev.__groupCount})` : ev.kind === "booking" ? clientById(ev.clientId)?.name : job?.name;
                  return (
                    <div key={isGroupCard ? ev.groupId : ev.id} onClick={(e) => { if (isGroupCard) { e.stopPropagation(); onGroupClick(ev.groupId); } }} className={`text-[10px] truncate px-1 py-0.5 rounded ${c.bg} ${c.text}`}>{ev.time} {label}</div>
                  );
                })}
                {overflow > 0 && <div className="text-[10px] text-slate-400 px-1">+{overflow} more</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function GroupDetail({ groupId, data, onClose, onSetAttendeeStatus, onRemoveAttendee, onCancelGroup, onReschedule, onToggleDeposit }) {
  const attendees = data.bookings.filter((b) => b.groupId === groupId).sort((a, b) => (data.clients.find((c) => c.id === a.clientId)?.name || "").localeCompare(data.clients.find((c) => c.id === b.clientId)?.name || ""));
  const first = attendees[0];
  const [date, setDate] = useState(first?.date || todayStr());
  const [time, setTime] = useState(first?.time || "09:00");

  useEffect(() => {
    if (attendees.length === 0) onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attendees.length]);

  if (!first) return null;

  const job = data.jobs.find((j) => j.id === first.jobId);
  const service = data.services.find((s) => s.id === first.serviceId);

  const saveReschedule = () => onReschedule(groupId, date, time);

  return (
    <Modal title="Group session" onClose={onClose} wide>
      <div className="flex items-center gap-2 mb-4">
        <JobBadge job={job} />
        <span className="text-sm font-medium text-slate-800">{service?.name || "Class"}</span>
        <span className="text-xs text-slate-400">· {attendees.length}{first.capacity ? `/${first.capacity}` : ""} enrolled</span>
      </div>

      <div className="flex items-end gap-2 mb-4">
        <Field label="Date"><input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Time"><input type="time" className={inputCls} value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        <button onClick={saveReschedule} className="text-xs font-medium border border-slate-200 rounded-lg px-3 py-2 hover:bg-slate-50 mb-3">Reschedule whole class</button>
      </div>

      <div className="border-t border-slate-100 pt-3">
        <span className="block text-xs font-medium text-slate-500 mb-2">Roster</span>
        <div className="space-y-1.5 max-h-64 overflow-y-auto mb-3">
          {attendees.map((b) => {
            const client = data.clients.find((c) => c.id === b.clientId);
            return (
              <div key={b.id} className="flex items-center gap-2 border border-slate-100 rounded-lg px-3 py-2">
                <span className="flex-1 text-sm text-slate-700">{client?.name || "Unknown"}</span>
                {b.seriesId && <Repeat size={11} className="text-slate-400" />}
                {Number(b.depositRequired) > 0 && (
                  <button onClick={() => onToggleDeposit(b.id)} className={`text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap ${b.depositPaid ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                    {b.depositPaid ? "Deposit ✓" : `Deposit due ${fmtMoney(b.depositRequired)}`}
                  </button>
                )}
                <select value={b.status} onChange={(e) => onSetAttendeeStatus(b.id, e.target.value)} className="text-xs border border-slate-200 rounded-md px-1.5 py-1 capitalize">
                  {["scheduled", "completed", "cancelled", "no-show"].map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <button onClick={() => onRemoveAttendee(b.id)} className="text-slate-400 hover:text-red-600 p-1"><X size={13} /></button>
              </div>
            );
          })}
        </div>
      </div>

      <button onClick={() => onCancelGroup(groupId)} className="w-full text-sm font-medium text-red-600 border border-red-200 rounded-lg py-2 hover:bg-red-50">Cancel entire class (this date)</button>
    </Modal>
  );
}

function SessionsTab({ data, persist, gigJobs, gigJobId, setGigJobId }) {
  const [filter, setFilter] = useState("upcoming"); // 'upcoming' | 'past' | 'all'
  const [serviceFilter, setServiceFilter] = useState("all");
  const [clientFilter, setClientFilter] = useState("all");
  const [viewingId, setViewingId] = useState(null);
  const [fullEditing, setFullEditing] = useState(null);

  useEffect(() => {
    setServiceFilter("all");
    setClientFilter("all");
  }, [gigJobId]);

  if (gigJobs.length === 0) return <EmptyState text="Sessions belong to a 'Gig / Clients' job. Add one from the Jobs tab first." />;

  const today = todayStr();
  const clientById = (id) => data.clients.find((c) => c.id === id);
  const serviceById = (id) => data.services.find((s) => s.id === id);
  const servicesForJob = data.services.filter((s) => s.jobId === gigJobId);
  const clientsForJob = data.clients.filter((c) => c.jobId === gigJobId);

  const filtered = data.bookings.filter((b) => b.jobId === gigJobId).filter((b) => {
    if (filter === "upcoming") return b.date >= today && b.status === "scheduled";
    if (filter === "past") return b.date < today || b.status === "completed" || b.status === "no-show";
    return true;
  }).filter((b) => serviceFilter === "all" || b.serviceId === serviceFilter)
    .filter((b) => clientFilter === "all" || b.clientId === clientFilter);
  const sorted = [...filtered].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const ordered = filter === "past" ? sorted.reverse() : sorted;

  const viewing = viewingId ? data.bookings.find((b) => b.id === viewingId) : null;

  return (
    <div>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <GigJobSelector gigJobs={gigJobs} gigJobId={gigJobId} setGigJobId={setGigJobId} />
          <div className="flex gap-1 bg-white border border-slate-200 rounded-lg p-1">
            {["upcoming", "past", "all"].map((f) => (
              <button key={f} onClick={() => setFilter(f)} className={`text-xs font-medium px-3 py-1.5 rounded-md capitalize ${filter === f ? "bg-slate-900 text-white" : "text-slate-500"}`}>{f}</button>
            ))}
          </div>
          <select value={serviceFilter} onChange={(e) => setServiceFilter(e.target.value)} className="text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white">
            <option value="all">All lessons/services</option>
            {servicesForJob.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select value={clientFilter} onChange={(e) => setClientFilter(e.target.value)} className="text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white">
            <option value="all">All clients</option>
            {clientsForJob.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>

      {ordered.length === 0 ? (
        <EmptyState text="No sessions here." />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
          {ordered.map((b) => {
            const client = clientById(b.clientId);
            const service = serviceById(b.serviceId);
            const needsDeposit = Number(b.depositRequired) > 0 && !b.depositPaid;
            return (
              <div key={b.id} onClick={() => setViewingId(b.id)} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 cursor-pointer">
                <div className="w-24 text-sm shrink-0">
                  <div className="font-semibold text-slate-800">{fmtDate(b.date)}</div>
                  <div className="text-xs text-slate-400">{b.time}</div>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate flex items-center gap-1.5">
                    {client?.name || "Unknown"} — {service?.name || "Session"}
                    {b.groupId && <Users2 size={11} className="text-slate-400" />}
                    {b.prepNotes && <ClipboardList size={11} className="text-slate-400" />}
                    {b.notes && <StickyNote size={11} className="text-slate-400" />}
                  </div>
                  <div className="text-xs text-slate-500 flex items-center gap-1.5">
                    {fmtMoney(bookingTotal(b))}{b.invoiced ? " · invoiced" : ""}
                    {b.courseId && (() => {
                      const course = data.courses.find((c) => c.id === b.courseId);
                      return course ? <span className="text-[11px] font-medium px-1.5 py-0 rounded-full bg-indigo-50 text-indigo-700 flex items-center gap-0.5"><GraduationCap size={10} /> {course.name} · step {b.courseStepIndex + 1}</span> : null;
                    })()}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {needsDeposit && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 whitespace-nowrap">Deposit due</span>}
                  <StatusPill status={b.status} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {viewing && (
        <SessionDetailPanel
          booking={viewing}
          data={data}
          persist={persist}
          onClose={() => setViewingId(null)}
          onFullEdit={() => { setFullEditing(viewing); setViewingId(null); }}
        />
      )}

      {fullEditing && (
        <EventForm
          event={fullEditing}
          data={data}
          onSave={(result) => {
            const { kind, ...ev } = result;
            persist({ ...data, bookings: data.bookings.map((b) => (b.id === ev.id ? ev : b)) });
            setFullEditing(null);
          }}
          onClose={() => setFullEditing(null)}
        />
      )}
    </div>
  );
}

function SessionDetailPanel({ booking, data, persist, onClose, onFullEdit }) {
  const client = data.clients.find((c) => c.id === booking.clientId);
  const service = data.services.find((s) => s.id === booking.serviceId);
  const job = data.jobs.find((j) => j.id === booking.jobId);
  const course = booking.courseId ? data.courses.find((c) => c.id === booking.courseId) : null;

  const [prepNotes, setPrepNotes] = useState(booking.prepNotes || "");
  const [notes, setNotes] = useState(booking.notes || "");

  const updateBooking = (patch) => persist({ ...data, bookings: data.bookings.map((b) => (b.id === booking.id ? { ...b, ...patch } : b)) });
  const toggleDeposit = () => updateBooking({ depositPaid: !booking.depositPaid });
  const setStatus = (status) => updateBooking({ status });

  const relatedInvoices = data.invoices.filter((inv) => inv.bookingIds?.includes(booking.id));
  const canInvoice = (booking.status === "completed" || booking.status === "no-show") && !booking.invoiced;

  const generateInvoice = () => {
    const items = [
      { description: service?.name || "Service", qty: 1, price: Number(booking.price || 0) },
      ...(booking.addOns || []).map((a) => ({ description: a.name, qty: 1, price: Number(a.price || 0) })),
      ...(booking.depositPaid && Number(booking.depositRequired) > 0 ? [{ description: "Deposit already paid", qty: 1, price: -Number(booking.depositRequired) }] : []),
    ];
    const total = items.reduce((s, i) => s + i.price * i.qty, 0);
    const invoice = { id: uid(), jobId: booking.jobId, clientId: booking.clientId, date: todayStr(), items, total, status: "unpaid", bookingIds: [booking.id], sentAt: null };
    persist({ ...data, invoices: [...data.invoices, invoice], bookings: data.bookings.map((b) => (b.id === booking.id ? { ...b, invoiced: true } : b)) });
  };
  const toggleInvoiceStatus = (invId) => persist({ ...data, invoices: data.invoices.map((i) => (i.id === invId ? { ...i, status: i.status === "paid" ? "unpaid" : "paid" } : i)) });
  const markInvoiceSent = (invId) => persist({ ...data, invoices: data.invoices.map((i) => (i.id === invId ? { ...i, sentAt: new Date().toISOString() } : i)) });

  return (
    <Modal title="Session details" onClose={onClose} wide>
      <div className="flex items-start justify-between mb-1 gap-2">
        <div>
          <div className="text-sm font-semibold text-slate-800">{client?.name || "Unknown"} — {service?.name || "Session"}</div>
          <div className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5 flex-wrap">
            {fmtDate(booking.date)} at {booking.time} · {booking.duration}m <JobBadge job={job} />
            {course && <span className="text-[11px] font-medium px-1.5 py-0 rounded-full bg-indigo-50 text-indigo-700 flex items-center gap-0.5"><GraduationCap size={10} /> {course.name} · step {booking.courseStepIndex + 1} of {course.steps.length}</span>}
          </div>
        </div>
        <select value={booking.status} onChange={(e) => setStatus(e.target.value)} className="text-xs border border-slate-200 rounded-md px-2 py-1 capitalize shrink-0">
          {["scheduled", "completed", "cancelled", "no-show"].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      <div className="border-t border-slate-100 mt-3 pt-3">
        <h4 className="text-xs font-semibold text-slate-500 mb-2">Deposit</h4>
        {Number(booking.depositRequired) > 0 ? (
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-600">{fmtMoney(booking.depositRequired)} required</span>
            <button onClick={toggleDeposit} className={`text-xs font-medium px-2.5 py-1 rounded-full ${booking.depositPaid ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
              {booking.depositPaid ? "Collected ✓" : "Mark collected"}
            </button>
          </div>
        ) : <p className="text-sm text-slate-400">No deposit required for this session.</p>}
      </div>

      <div className="border-t border-slate-100 mt-3 pt-3">
        <h4 className="text-xs font-semibold text-slate-500 mb-2">Prep notes</h4>
        <textarea className={inputCls} rows={2} value={prepNotes} onChange={(e) => setPrepNotes(e.target.value)} onBlur={() => updateBooking({ prepNotes })} placeholder="What to bring or prepare before this one…" />
      </div>

      <div className="border-t border-slate-100 mt-3 pt-3">
        <h4 className="text-xs font-semibold text-slate-500 mb-2">Session notes</h4>
        <textarea className={inputCls} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => updateBooking({ notes })} placeholder="How it went, focus areas…" />
      </div>

      <div className="border-t border-slate-100 mt-3 pt-3">
        <h4 className="text-xs font-semibold text-slate-500 mb-2">Invoice</h4>
        {relatedInvoices.length > 0 ? (
          <div className="space-y-2">
            {relatedInvoices.map((inv) => {
              const { subject, body } = buildInvoiceEmail(inv, client, job);
              return (
                <div key={inv.id} className="flex items-center justify-between text-sm border border-slate-100 rounded-lg px-3 py-2">
                  <span>{fmtDate(inv.date)} · {fmtMoney(inv.total)}</span>
                  <div className="flex items-center gap-2">
                    <a href={mailtoLink(client?.email, subject, body)} onClick={() => markInvoiceSent(inv.id)} className="text-xs font-medium border border-slate-200 rounded-lg px-2.5 py-1 hover:bg-slate-50 flex items-center gap-1"><Mail size={11} /> {inv.sentAt ? "Resend" : "Send"}</a>
                    <button onClick={() => toggleInvoiceStatus(inv.id)} className={`text-xs font-medium px-2.5 py-1 rounded-full ${inv.status === "paid" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{inv.status}</button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : canInvoice ? (
          <button onClick={generateInvoice} className="text-xs font-medium bg-slate-900 text-white px-3 py-1.5 rounded-lg hover:bg-slate-800">Generate invoice for this session</button>
        ) : (
          <p className="text-sm text-slate-400">{booking.status === "scheduled" ? "Can be invoiced once this session is marked completed or no-show." : "Nothing to invoice."}</p>
        )}
      </div>

      <button onClick={onFullEdit} className="w-full text-xs font-medium text-slate-500 hover:text-slate-900 underline underline-offset-2 mt-4 text-center">Full edit (reschedule, add-ons, online link, recurrence…)</button>
    </Modal>
  );
}

function EventForm({ event, prefill, data, onSave, onClose }) {
  const isEditingExisting = !!event;
  const initialJobId = event?.jobId || prefill?.jobId || data.jobs[0]?.id || "";
  const [jobId, setJobId] = useState(initialJobId);
  const job = data.jobs.find((j) => j.id === jobId);
  const kind = job?.type === "gig" ? "booking" : "shift";

  const gigServices = data.services.filter((s) => s.jobId === jobId);
  const gigClients = data.clients.filter((c) => c.jobId === jobId);
  const prefillService = gigServices.find((s) => s.id === prefill?.serviceId);

  const [clientId, setClientId] = useState(event?.clientId || prefill?.clientId || gigClients[0]?.id || "");
  const [serviceId, setServiceId] = useState(event?.serviceId || prefill?.serviceId || gigServices[0]?.id || "");
  const [date, setDate] = useState(event?.date || prefill?.prefillDate || todayStr());
  const [time, setTime] = useState(event?.time || prefill?.prefillTime || "09:00");
  const [duration, setDuration] = useState(event?.duration || (kind === "booking" ? prefillService?.duration || gigServices[0]?.duration || 60 : 240));
  const [endTime, setEndTime] = useState(event?.kind === "shift" || (!isEditingExisting && kind === "shift") ? minutesToTime(timeToMinutes(time) + duration) : minutesToTime(timeToMinutes(time) + duration));
  const [price, setPrice] = useState(event?.price ?? prefillService?.price ?? gigServices[0]?.price ?? 0);
  const [tips, setTips] = useState(event?.tips || 0);
  const [provider, setProvider] = useState(event?.provider || "");
  const [status, setStatus] = useState(event?.status || "scheduled");
  const [notes, setNotes] = useState(event?.notes || "");
  const [prepNotes, setPrepNotes] = useState(event?.prepNotes || "");
  const [isOnline, setIsOnline] = useState(event?.isOnline || false);
  const [meetingLink, setMeetingLink] = useState(event?.meetingLink || "");
  const [addOns, setAddOns] = useState(event?.addOns || []);
  const [newAddOnName, setNewAddOnName] = useState("");
  const [newAddOnPrice, setNewAddOnPrice] = useState("");
  const [depositRequired, setDepositRequired] = useState(event?.depositRequired ?? depositForService(prefillService || gigServices.find((s) => s.id === (event?.serviceId || gigServices[0]?.id)), event?.price ?? prefillService?.price ?? gigServices[0]?.price ?? 0));
  const [depositPaid, setDepositPaid] = useState(event?.depositPaid || false);

  const [isGroup, setIsGroup] = useState(false);
  const [attendeeIds, setAttendeeIds] = useState(event?.clientId ? [event.clientId] : []);
  const [capacity, setCapacity] = useState(10);
  const [linkedGroupId, setLinkedGroupId] = useState("");

  const [repeats, setRepeats] = useState(false);
  const [daysOfWeek, setDaysOfWeek] = useState([toDate(date).getDay()]);
  const [endType, setEndType] = useState("count");
  const [endCount, setEndCount] = useState(8);
  const [seriesEndDate, setSeriesEndDate] = useState(addDays(date, 56));

  const isPartOfSeries = !!(event && event.seriesId);

  const onJobChange = (id) => {
    setJobId(id);
    const j = data.jobs.find((x) => x.id === id);
    if (j?.type === "gig") {
      const svcs = data.services.filter((s) => s.jobId === id);
      const cls = data.clients.filter((c) => c.jobId === id);
      setServiceId(svcs[0]?.id || "");
      setClientId(cls[0]?.id || "");
      setDuration(svcs[0]?.duration || 60);
      setPrice(svcs[0]?.price ?? 0);
    }
  };
  const onServiceChange = (id) => {
    setServiceId(id);
    const s = gigServices.find((x) => x.id === id);
    if (s) {
      setDuration(s.duration);
      setPrice(s.price);
      setDepositRequired(depositForService(s, s.price));
      setDepositPaid(false);
    }
  };
  const toggleDay = (dow) => setDaysOfWeek((cur) => (cur.includes(dow) ? cur.filter((d) => d !== dow) : [...cur, dow].sort()));
  const toggleAttendee = (id) => setAttendeeIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= (Number(capacity) || 999) ? cur : [...cur, id]));
  const addAddOn = () => {
    if (!newAddOnName.trim()) return;
    setAddOns((cur) => [...cur, { id: uid(), name: newAddOnName.trim(), price: Number(newAddOnPrice || 0) }]);
    setNewAddOnName("");
    setNewAddOnPrice("");
  };
  const removeAddOn = (id) => setAddOns((cur) => cur.filter((a) => a.id !== id));

  const handleSave = () => {
    if (kind === "booking") {
      if (isGroup && !isEditingExisting) {
        const groupCapacity = Number(capacity);
        if (repeats && daysOfWeek.length > 0) {
          const dates = generateSeriesDates(date, daysOfWeek, endType, Number(endCount), seriesEndDate);
          const attendeeSeriesIds = {};
          attendeeIds.forEach((id) => { attendeeSeriesIds[id] = uid(); });
          const instances = [];
          dates.forEach((d) => {
            const groupId = uid();
            attendeeIds.forEach((cid) => {
              instances.push({
                id: uid(), jobId, clientId: cid, serviceId, date: d, time, duration: Number(duration), provider, status: "scheduled", price: Number(price), notes: "", prepNotes, clientPackageId: null, invoiced: false, seriesId: attendeeSeriesIds[cid], isOnline, meetingLink, groupId, groupRecordId: linkedGroupId || null, capacity: groupCapacity, addOns, depositRequired, depositPaid: false,
              });
            });
          });
          onSave({ __series: true, kind: "booking", instances });
        } else {
          const groupId = uid();
          const instances = attendeeIds.map((cid) => ({
            id: uid(), jobId, clientId: cid, serviceId, date, time, duration: Number(duration), provider, status: "scheduled", price: Number(price), notes: "", prepNotes, clientPackageId: null, invoiced: false, seriesId: null, isOnline, meetingLink, groupId, groupRecordId: linkedGroupId || null, capacity: groupCapacity, addOns, depositRequired, depositPaid: false,
          }));
          onSave({ __series: true, kind: "booking", instances });
        }
        return;
      }
      const base = { id: event?.id || uid(), jobId, clientId, serviceId, date, time, duration: Number(duration), provider, status, price: Number(price), notes, prepNotes, clientPackageId: null, invoiced: event?.invoiced || false, seriesId: event?.seriesId || (repeats ? uid() : null), isOnline, meetingLink, groupId: event?.groupId || null, groupRecordId: event?.groupRecordId || null, capacity: event?.capacity || null, addOns, depositRequired: Number(depositRequired || 0), depositPaid, courseId: event?.courseId || null, enrollmentId: event?.enrollmentId || null, courseStepIndex: event?.courseStepIndex ?? null };
      if (!isEditingExisting && repeats && daysOfWeek.length > 0) {
        const instances = generateSeriesInstances(base, daysOfWeek, endType, Number(endCount), seriesEndDate);
        onSave({ __series: true, kind: "booking", instances });
      } else {
        onSave({ kind: "booking", ...base });
      }
    } else {
      const dur = Math.max(15, timeToMinutes(endTime) - timeToMinutes(time));
      const base = { id: event?.id || uid(), jobId, date, time, duration: dur, endTime, tips: Number(tips || 0), status, notes, seriesId: event?.seriesId || (repeats ? uid() : null) };
      if (!isEditingExisting && repeats && daysOfWeek.length > 0) {
        const instances = generateSeriesInstances(base, daysOfWeek, endType, Number(endCount), seriesEndDate);
        onSave({ __series: true, kind: "shift", instances });
      } else {
        onSave({ kind: "shift", ...base });
      }
    }
  };

  const canSave = kind === "booking" ? (isGroup ? attendeeIds.length > 0 && serviceId : (clientId && serviceId)) : (jobId && time && endTime);

  return (
    <Modal title={event ? "Edit" : "New session / shift"} onClose={onClose} wide>
      {isPartOfSeries && (
        <div className="mb-3 flex items-center gap-1.5 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
          <Repeat size={12} /> Part of a recurring series. Changes here apply to this occurrence only.
        </div>
      )}
      <Field label="Job">
        <select className={inputCls} value={jobId} onChange={(e) => onJobChange(e.target.value)} disabled={isEditingExisting}>
          {data.jobs.length === 0 && <option value="">Add a job first</option>}
          {data.jobs.map((j) => <option key={j.id} value={j.id}>{j.name} ({JOB_TYPE_META[j.type].label})</option>)}
        </select>
      </Field>

      {kind === "booking" ? (
        <>
          {!isEditingExisting && (
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700 mb-3 cursor-pointer">
              <input type="checkbox" checked={isGroup} onChange={(e) => setIsGroup(e.target.checked)} /><Users2 size={14} /> Group session (multiple clients)
            </label>
          )}
          {isGroup && !isEditingExisting && (data.groups || []).filter((g) => g.jobId === jobId && !g.archived).length > 0 && (
            <Field label="Link to a saved group (optional)">
              <select
                className={inputCls}
                value={linkedGroupId}
                onChange={(e) => {
                  const gid = e.target.value;
                  setLinkedGroupId(gid);
                  const g = (data.groups || []).find((x) => x.id === gid);
                  if (g) setAttendeeIds(g.memberClientIds);
                }}
              >
                <option value="">None — pick attendees manually</option>
                {(data.groups || []).filter((g) => g.jobId === jobId && !g.archived).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            {isGroup && !isEditingExisting ? (
              <Field label={`Attendees (${attendeeIds.length}/${capacity})`}>
                <div className="border border-slate-300 rounded-lg max-h-32 overflow-y-auto p-2 space-y-1">
                  {gigClients.length === 0 && <span className="text-xs text-slate-400">Add clients first</span>}
                  {gigClients.map((c) => (
                    <label key={c.id} className="flex items-center gap-2 text-sm cursor-pointer">
                      <input type="checkbox" checked={attendeeIds.includes(c.id)} onChange={() => toggleAttendee(c.id)} disabled={!attendeeIds.includes(c.id) && attendeeIds.length >= Number(capacity)} />
                      {c.name}
                    </label>
                  ))}
                </div>
              </Field>
            ) : (
              <Field label="Client">
                <select className={inputCls} value={clientId} onChange={(e) => setClientId(e.target.value)} disabled={isEditingExisting && !!event?.groupId}>
                  {gigClients.length === 0 && <option value="">Add a client first</option>}
                  {gigClients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
            )}
            {isGroup && !isEditingExisting ? (
              <Field label="Capacity">
                <input type="number" min="1" className={inputCls} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
              </Field>
            ) : (
              <Field label="Service">
                <select className={inputCls} value={serviceId} onChange={(e) => onServiceChange(e.target.value)}>
                  {gigServices.length === 0 && <option value="">Add a service first</option>}
                  {gigServices.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
            )}
          </div>
          {isGroup && !isEditingExisting && (
            <Field label="Service / class">
              <select className={inputCls} value={serviceId} onChange={(e) => onServiceChange(e.target.value)}>
                {gigServices.length === 0 && <option value="">Add a service first</option>}
                {gigServices.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
          )}
          <div className="grid grid-cols-3 gap-3">
            <Field label="Date"><input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
            <Field label="Time"><input type="time" className={inputCls} value={time} onChange={(e) => setTime(e.target.value)} /></Field>
            <Field label="Duration (min)"><input type="number" className={inputCls} value={duration} onChange={(e) => setDuration(e.target.value)} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Price per attendee"><input type="number" className={inputCls} value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
            <Field label="Provider"><input className={inputCls} value={provider} onChange={(e) => setProvider(e.target.value)} placeholder="optional" /></Field>
          </div>
          <div className="border-t border-slate-100 pt-3">
            <span className="block text-xs font-medium text-slate-500 mb-2">Add-ons / products <span className="text-slate-300 font-normal">(color add-on, retail product, materials fee…)</span></span>
            {addOns.length > 0 && (
              <div className="space-y-1 mb-2">
                {addOns.map((a) => (
                  <div key={a.id} className="flex items-center gap-2 text-sm">
                    <span className="flex-1 text-slate-700">{a.name}</span>
                    <span className="text-slate-500">{fmtMoney(a.price)}</span>
                    <button onClick={() => removeAddOn(a.id)} className="text-slate-400 hover:text-red-600"><X size={13} /></button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <input className={`${inputCls} flex-1`} value={newAddOnName} onChange={(e) => setNewAddOnName(e.target.value)} placeholder="e.g. Toner add-on, workbook" />
              <input type="number" className={`${inputCls} w-24`} value={newAddOnPrice} onChange={(e) => setNewAddOnPrice(e.target.value)} placeholder="$" />
              <button type="button" onClick={addAddOn} className="text-xs font-medium border border-slate-200 rounded-lg px-3 hover:bg-slate-50">Add</button>
            </div>
            {(price > 0 || addOns.length > 0) && (
              <div className="text-xs text-slate-500 mt-2">Total: {fmtMoney(Number(price || 0) + addOns.reduce((s, a) => s + Number(a.price || 0), 0))}</div>
            )}
          </div>
          <div className="border-t border-slate-100 pt-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-500">Deposit</span>
              {depositRequired > 0 && <span className="text-xs text-slate-400">{fmtMoney(depositRequired)} required</span>}
            </div>
            <Field label="Deposit amount"><input type="number" className={inputCls} value={depositRequired} onChange={(e) => setDepositRequired(e.target.value)} /></Field>
            {Number(depositRequired) > 0 && (
              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input type="checkbox" checked={depositPaid} onChange={(e) => setDepositPaid(e.target.checked)} /> Deposit collected
              </label>
            )}
          </div>
          <Field label="Prep notes"><textarea className={inputCls} rows={2} value={prepNotes} onChange={(e) => setPrepNotes(e.target.value)} placeholder="What to bring or prepare before this one — ingredients, materials, equipment…" /></Field>
          {!isGroup && <Field label="Notes"><textarea className={inputCls} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="How it went, focus areas…" /></Field>}
          <div className="border-t border-slate-100 pt-3">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700 mb-2 cursor-pointer">
              <input type="checkbox" checked={isOnline} onChange={(e) => setIsOnline(e.target.checked)} /><Video size={14} /> Online session
            </label>
            {isOnline && <Field label="Meeting link"><input className={inputCls} value={meetingLink} onChange={(e) => setMeetingLink(e.target.value)} placeholder="https://zoom.us/j/…" /></Field>}
            {isOnline && isEditingExisting && (
              <div className="flex items-center gap-2 mt-1">
                <a href={googleCalendarLink({ date, time, duration, meetingLink }, gigClients.find((c) => c.id === clientId)?.name, gigServices.find((s) => s.id === serviceId)?.name)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-xs font-medium border border-slate-200 rounded-lg px-3 py-1.5 hover:bg-slate-50"><ExternalLink size={12} /> Add to Google Calendar</a>
                <button type="button" onClick={() => downloadICS({ id: event.id, date, time, duration, meetingLink }, gigClients.find((c) => c.id === clientId)?.name, gigServices.find((s) => s.id === serviceId)?.name)} className="flex items-center gap-1.5 text-xs font-medium border border-slate-200 rounded-lg px-3 py-1.5 hover:bg-slate-50"><Download size={12} /> Download .ics</button>
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Date"><input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
            <Field label="Start"><input type="time" className={inputCls} value={time} onChange={(e) => setTime(e.target.value)} /></Field>
            <Field label="End"><input type="time" className={inputCls} value={endTime} onChange={(e) => setEndTime(e.target.value)} /></Field>
          </div>
          {job?.hourly?.tracksTips && (
            <Field label="Tips"><input type="number" className={inputCls} value={tips} onChange={(e) => setTips(e.target.value)} /></Field>
          )}
          <Field label="Notes"><textarea className={inputCls} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything worth remembering about this shift…" /></Field>
        </>
      )}

      <Field label="Status">
        <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
          {["scheduled", "completed", "cancelled", "no-show"].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </Field>

      {!isEditingExisting && (
        <div className="border-t border-slate-100 pt-3 mt-1">
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700 mb-2 cursor-pointer">
            <input type="checkbox" checked={repeats} onChange={(e) => setRepeats(e.target.checked)} /><Repeat size={14} /> Repeat
          </label>
          {repeats && (
            <div className="bg-slate-50 rounded-lg p-3 space-y-3">
              <div>
                <span className="block text-xs font-medium text-slate-500 mb-1.5">On these days</span>
                <div className="flex gap-1.5">
                  {DAY_LABELS.map((label, dow) => (
                    <button type="button" key={dow} onClick={() => toggleDay(dow)} className={`w-9 h-9 rounded-full text-xs font-medium ${daysOfWeek.includes(dow) ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-500"}`}>{label[0]}</button>
                  ))}
                </div>
              </div>
              <div>
                <span className="block text-xs font-medium text-slate-500 mb-1.5">Ends</span>
                <div className="flex items-center gap-2 mb-2">
                  <label className="flex items-center gap-1.5 text-sm"><input type="radio" checked={endType === "count"} onChange={() => setEndType("count")} /> After</label>
                  <input type="number" disabled={endType !== "count"} className={`${inputCls} w-20 disabled:opacity-40`} value={endCount} onChange={(e) => setEndCount(e.target.value)} />
                  <span className="text-sm text-slate-500">sessions</span>
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 text-sm"><input type="radio" checked={endType === "date"} onChange={() => setEndType("date")} /> Until</label>
                  <input type="date" disabled={endType !== "date"} className={`${inputCls} disabled:opacity-40`} value={seriesEndDate} onChange={(e) => setSeriesEndDate(e.target.value)} />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <button disabled={!canSave} onClick={handleSave} className="w-full bg-slate-900 text-white text-sm font-medium py-2.5 rounded-lg disabled:opacity-40 mt-3">
        {!isEditingExisting && repeats ? "Create recurring events" : "Save"}
      </button>
    </Modal>
  );
}

/* ---------------- jobs ---------------- */

function Jobs({ data, persist }) {
  const [editing, setEditing] = useState(null);
  const [logPaycheckFor, setLogPaycheckFor] = useState(null);
  const [availabilityFor, setAvailabilityFor] = useState(null);

  const saveJob = (job) => {
    const exists = data.jobs.some((j) => j.id === job.id);
    const jobs = exists ? data.jobs.map((j) => (j.id === job.id ? job : j)) : [...data.jobs, { ...job, colorIndex: data.jobs.length }];
    persist({ ...data, jobs });
    setEditing(null);
  };
  const removeJob = (id) => persist({ ...data, jobs: data.jobs.filter((j) => j.id !== id) });

  const savePaycheck = (paycheck) => {
    persist({ ...data, paychecks: [...data.paychecks, paycheck] });
    setLogPaycheckFor(null);
  };

  const today = todayStr();
  const thisMonth = today.slice(0, 7);

  // Gig/self-employed jobs need frequent edits (clients, availability, deposits) — keep them
  // up top. Salaried/hourly jobs are recurring and mostly "set and forget" — push them down.
  const sortedJobs = [...data.jobs].sort((a, b) => (a.type === "gig" ? 0 : 1) - (b.type === "gig" ? 0 : 1));

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-semibold text-slate-700">Your jobs</h2>
        <button onClick={() => setEditing("new")} className="flex items-center gap-1.5 bg-slate-900 text-white text-sm font-medium px-3.5 py-2 rounded-lg hover:bg-slate-800"><Plus size={15} /> Add job</button>
      </div>

      {data.jobs.length === 0 ? (
        <EmptyState text="No jobs yet — add your first one to start scheduling and tracking income." cta="Add a job" onClick={() => setEditing("new")} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {sortedJobs.map((job) => {
            const c = colorForJob(job);
            const Icon = JOB_TYPE_META[job.type].icon;
            const recentPaychecks = data.paychecks.filter((p) => p.jobId === job.id).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
            const shiftsThisMonth = data.shifts.filter((s) => s.jobId === job.id && s.date.startsWith(thisMonth) && s.status === "completed");
            const hoursThisMonth = shiftsThisMonth.reduce((s, sh) => s + sh.duration / 60, 0);
            const earningsThisMonth = shiftsThisMonth.reduce((s, sh) => s + (sh.duration / 60) * (job.hourly?.rate || 0) + Number(sh.tips || 0), 0);
            const clientCount = data.clients.filter((cl) => cl.jobId === job.id).length;
            const revenueThisMonth = data.bookings.filter((b) => b.jobId === job.id && b.date.startsWith(thisMonth) && b.status === "completed").reduce((s, b) => s + bookingTotal(b), 0);
            const pendingRequestCount = (data.requests || []).filter((r) => r.jobId === job.id && r.status === "pending").length;

            return (
              <div key={job.id} className={`bg-white rounded-xl border-l-4 ${c.border} border-y border-r border-slate-200 p-4`}>
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2">
                    <span className={`p-1.5 rounded-lg ${c.bg} ${c.text}`}><Icon size={14} /></span>
                    <div>
                      <div className="font-medium text-sm">{job.name}</div>
                      <div className="text-xs text-slate-400">{job.employer} · {JOB_TYPE_META[job.type].label}</div>
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <button onClick={() => setEditing(job)} className="text-slate-400 hover:text-slate-700 p-1"><Pencil size={13} /></button>
                    <button onClick={() => removeJob(job.id)} className="text-slate-400 hover:text-red-600 p-1"><Trash2 size={13} /></button>
                  </div>
                </div>

                {job.type === "salaried" && (
                  <div className="mt-3">
                    <div className="text-xs text-slate-500 mb-2">{fmtMoney(job.salary?.amount)} / {job.salary?.frequency}</div>
                    <button onClick={() => setLogPaycheckFor(job)} className="text-xs font-medium border border-slate-200 rounded-lg px-2.5 py-1.5 hover:bg-slate-50">Log paycheck</button>
                    {recentPaychecks.length > 0 && (
                      <div className="mt-2 space-y-1">
                        {recentPaychecks.map((p) => <div key={p.id} className="text-xs text-slate-500 flex justify-between"><span>{fmtDate(p.date)}</span><span>{fmtMoney(p.amount)}</span></div>)}
                      </div>
                    )}
                  </div>
                )}
                {job.type === "hourly" && (
                  <div className="mt-3 text-xs text-slate-500 space-y-1">
                    <div>{fmtMoney(job.hourly?.rate)}/hr{job.hourly?.tracksTips ? " + tips" : ""}</div>
                    <div>{hoursThisMonth.toFixed(1)} hrs this month · {fmtMoney(earningsThisMonth)}</div>
                  </div>
                )}
                {job.type === "gig" && (
                  <div className="mt-3 text-xs text-slate-500 space-y-2">
                    <div>{clientCount} client{clientCount === 1 ? "" : "s"}</div>
                    <div>{fmtMoney(revenueThisMonth)} revenue this month</div>
                    <button onClick={() => setAvailabilityFor(job)} className="text-xs font-medium border border-slate-200 rounded-lg px-2.5 py-1.5 hover:bg-slate-50 flex items-center gap-1 w-fit">
                      <CalendarDays size={11} /> Set availability
                      {pendingRequestCount > 0 && <span className="bg-amber-100 text-amber-700 text-[10px] font-semibold rounded-full px-1.5">{pendingRequestCount} pending</span>}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {editing && <JobForm job={editing === "new" ? null : editing} onSave={saveJob} onClose={() => setEditing(null)} />}
      {logPaycheckFor && <PaycheckForm job={logPaycheckFor} onSave={savePaycheck} onClose={() => setLogPaycheckFor(null)} />}
      {availabilityFor && <AvailabilityForm job={availabilityFor} data={data} persist={persist} onClose={() => setAvailabilityFor(null)} />}
    </div>
  );
}

function JobForm({ job, onSave, onClose }) {
  const [form, setForm] = useState(job || { id: uid(), name: "", employer: "", type: "salaried", salary: { amount: 0, frequency: "biweekly" }, hourly: { rate: 0, tracksTips: false }, trackShiftsOnCalendar: false, createdAt: todayStr() });

  return (
    <Modal title={job ? "Edit job" : "Add job"} onClose={onClose}>
      <Field label="Job name"><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Bank Teller, Server, Personal Training" /></Field>
      <Field label="Employer (optional)"><input className={inputCls} value={form.employer} onChange={(e) => setForm({ ...form, employer: e.target.value })} /></Field>
      <Field label="Type">
        <div className="grid grid-cols-1 gap-2">
          {Object.entries(JOB_TYPE_META).map(([key, meta]) => {
            const Icon = meta.icon;
            return (
              <button type="button" key={key} onClick={() => setForm({ ...form, type: key })} className={`flex items-center gap-2 text-left text-sm px-3 py-2 rounded-lg border ${form.type === key ? "border-slate-900 bg-slate-50" : "border-slate-200"}`}>
                <Icon size={15} /> <span className="font-medium">{meta.label}</span> <span className="text-xs text-slate-400">— {meta.hint}</span>
              </button>
            );
          })}
        </div>
      </Field>

      {form.type === "salaried" && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Pay amount"><input type="number" className={inputCls} value={form.salary.amount} onChange={(e) => setForm({ ...form, salary: { ...form.salary, amount: Number(e.target.value) } })} /></Field>
            <Field label="Frequency">
              <select className={inputCls} value={form.salary.frequency} onChange={(e) => setForm({ ...form, salary: { ...form.salary, frequency: e.target.value } })}>
                <option value="weekly">Weekly</option><option value="biweekly">Biweekly</option><option value="monthly">Monthly</option>
              </select>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700 mb-3 cursor-pointer">
            <input type="checkbox" checked={form.trackShiftsOnCalendar} onChange={(e) => setForm({ ...form, trackShiftsOnCalendar: e.target.checked })} />
            Show shifts for this job on the calendar
          </label>
        </>
      )}

      {form.type === "hourly" && (
        <>
          <Field label="Hourly rate"><input type="number" className={inputCls} value={form.hourly.rate} onChange={(e) => setForm({ ...form, hourly: { ...form.hourly, rate: Number(e.target.value) } })} /></Field>
          <label className="flex items-center gap-2 text-sm text-slate-700 mb-3 cursor-pointer">
            <input type="checkbox" checked={form.hourly.tracksTips} onChange={(e) => setForm({ ...form, hourly: { ...form.hourly, tracksTips: e.target.checked } })} />
            This job includes tips
          </label>
        </>
      )}

      {form.type === "gig" && <p className="text-xs text-slate-400 mb-3">Set up clients, services, and packages for this job from the Clients / Services & Packages tabs.</p>}

      <button disabled={!form.name.trim()} onClick={() => onSave(form)} className="w-full bg-slate-900 text-white text-sm font-medium py-2.5 rounded-lg disabled:opacity-40">Save job</button>
    </Modal>
  );
}

function PaycheckForm({ job, onSave, onClose }) {
  const [form, setForm] = useState({ id: uid(), jobId: job.id, date: todayStr(), amount: job.salary?.amount || 0, notes: "" });
  return (
    <Modal title={`Log paycheck — ${job.name}`} onClose={onClose}>
      <Field label="Date"><input type="date" className={inputCls} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
      <Field label="Amount"><input type="number" className={inputCls} value={form.amount} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} /></Field>
      <Field label="Notes"><input className={inputCls} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
      <button onClick={() => onSave(form)} className="w-full bg-slate-900 text-white text-sm font-medium py-2.5 rounded-lg">Save paycheck</button>
    </Modal>
  );
}

/* ---------------- availability (per gig job) ---------------- */

function AvailabilityForm({ job, data, persist, onClose }) {
  const blocks = (data.availability || []).filter((a) => a.jobId === job.id);
  const [daysOfWeek, setDaysOfWeek] = useState([1, 2, 3, 4, 5]);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");

  const toggleDay = (dow) => setDaysOfWeek((cur) => (cur.includes(dow) ? cur.filter((d) => d !== dow) : [...cur, dow].sort()));

  const addBlock = () => {
    if (daysOfWeek.length === 0) return;
    const block = { id: uid(), jobId: job.id, daysOfWeek, startTime, endTime };
    persist({ ...data, availability: [...(data.availability || []), block] });
  };
  const removeBlock = (id) => persist({ ...data, availability: (data.availability || []).filter((a) => a.id !== id) });

  return (
    <Modal title={`Availability — ${job.name}`} onClose={onClose}>
      <p className="text-xs text-slate-400 mb-3">Set the windows you're generally open to book. Client requests outside these hours get flagged so you catch them before approving — they're not blocked, just called out.</p>

      {blocks.length === 0 ? (
        <p className="text-sm text-slate-400 mb-4">No availability set yet — requests won't be checked against anything until you add a block.</p>
      ) : (
        <div className="space-y-1.5 mb-4">
          {blocks.map((b) => (
            <div key={b.id} className="flex items-center justify-between text-sm border border-slate-100 rounded-lg px-3 py-2">
              <span>{b.daysOfWeek.map((d) => DAY_LABELS[d]).join(", ")} · {b.startTime}–{b.endTime}</span>
              <button onClick={() => removeBlock(b.id)} className="text-slate-400 hover:text-red-600"><X size={14} /></button>
            </div>
          ))}
        </div>
      )}

      <div className="border-t border-slate-100 pt-3">
        <span className="block text-xs font-medium text-slate-500 mb-2">Add a block</span>
        <div className="flex gap-1.5 mb-3">
          {DAY_LABELS.map((label, dow) => (
            <button type="button" key={dow} onClick={() => toggleDay(dow)} className={`w-8 h-8 rounded-full text-xs font-medium ${daysOfWeek.includes(dow) ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-500"}`}>{label[0]}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 mb-3">
          <Field label="From"><input type="time" className={inputCls} value={startTime} onChange={(e) => setStartTime(e.target.value)} /></Field>
          <Field label="To"><input type="time" className={inputCls} value={endTime} onChange={(e) => setEndTime(e.target.value)} /></Field>
        </div>
        <button onClick={addBlock} className="text-xs font-medium border border-slate-200 rounded-lg px-3 py-1.5 hover:bg-slate-50">Add block</button>
      </div>
    </Modal>
  );
}

/* ---------------- job selector (shared by Clients/Catalog/Invoices) ---------------- */

function GigJobSelector({ gigJobs, gigJobId, setGigJobId }) {
  if (gigJobs.length === 0) return null;
  return (
    <select className="text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white" value={gigJobId || ""} onChange={(e) => setGigJobId(e.target.value)}>
      {gigJobs.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
    </select>
  );
}

/* ---------------- clients (scoped to a gig job) ---------------- */

const FOLLOWUP_THRESHOLD_DAYS = 21;

function computeClientStats(clientId, data) {
  const bookings = data.bookings.filter((b) => b.clientId === clientId);
  const relevant = bookings.filter((b) => b.status === "completed" || b.status === "no-show").sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const completed = relevant.filter((b) => b.status === "completed");
  const noShow = relevant.filter((b) => b.status === "no-show");
  const attendanceRate = relevant.length > 0 ? completed.length / relevant.length : null;
  const lastCompleted = [...completed].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).pop();
  const lastSessionDate = lastCompleted?.date || null;

  let streak = 0;
  for (let i = relevant.length - 1; i >= 0; i--) {
    if (relevant[i].status === "completed") streak++; else break;
  }

  const today = todayStr();
  const daysSinceLast = lastSessionDate ? Math.round((toDate(today) - toDate(lastSessionDate)) / 86400000) : null;
  const hasFutureBooking = bookings.some((b) => b.date >= today && b.status === "scheduled");
  const needsFollowUp = !hasFutureBooking && daysSinceLast !== null && daysSinceLast >= FOLLOWUP_THRESHOLD_DAYS;

  return { totalCompleted: completed.length, totalNoShow: noShow.length, attendanceRate, lastSessionDate, daysSinceLast, streak, needsFollowUp };
}

// Loyalty score: weighted mix of volume (completed sessions), attendance rate, and tenure,
// with a mild penalty for having gone quiet recently. Capped/weighted so no single factor dominates.
function computeLoyaltyScore(clientId, data) {
  const stats = computeClientStats(clientId, data);
  const client = data.clients.find((c) => c.id === clientId);
  const today = todayStr();
  const tenureDays = client ? Math.max(0, Math.round((toDate(today) - toDate(client.createdAt || today)) / 86400000)) : 0;
  const tenureMonths = tenureDays / 30;
  const volumePart = stats.totalCompleted * 8;
  const attendancePart = stats.attendanceRate !== null ? stats.attendanceRate * 40 : 0;
  const tenurePart = Math.min(tenureMonths * 3, 60);
  const recencyPenalty = stats.daysSinceLast !== null && stats.daysSinceLast > 30 ? Math.min((stats.daysSinceLast - 30) * 0.5, 40) : 0;
  return Math.max(0, Math.round(volumePart + attendancePart + tenurePart - recencyPenalty));
}

function computeGroupStats(groupRecordId, data) {
  const group = data.groups.find((g) => g.id === groupRecordId);
  const bookings = data.bookings.filter((b) => b.groupRecordId === groupRecordId);
  const relevant = bookings.filter((b) => b.status === "completed" || b.status === "no-show");
  const completed = relevant.filter((b) => b.status === "completed");
  const attendanceRate = relevant.length > 0 ? completed.length / relevant.length : null;
  const lastBooking = [...bookings].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).pop();
  const distinctOccurrences = new Set(bookings.map((b) => `${b.date}|${b.time}`)).size;
  const today = todayStr();
  const tenureDays = group ? Math.max(0, Math.round((toDate(today) - toDate(group.createdAt || today)) / 86400000)) : 0;
  const tenureMonths = tenureDays / 30;
  const volumePart = completed.length * 3;
  const attendancePart = attendanceRate !== null ? attendanceRate * 40 : 0;
  const tenurePart = Math.min(tenureMonths * 3, 60);
  const loyaltyScore = Math.max(0, Math.round(volumePart + attendancePart + tenurePart));
  return {
    memberCount: group?.memberClientIds?.length || 0,
    distinctOccurrences,
    completedAttendances: completed.length,
    attendanceRate,
    lastSessionDate: lastBooking?.date || null,
    loyaltyScore,
  };
}

function sessionNotesTimeline(clientId, data) {
  return data.bookings
    .filter((b) => b.clientId === clientId && b.notes && b.notes.trim())
    .map((b) => ({ ...b, serviceName: data.services.find((s) => s.id === b.serviceId)?.name || "Session" }))
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
}

function clientSessionHistory(clientId, data) {
  const today = todayStr();
  return data.bookings
    .filter((b) => b.clientId === clientId && (b.date < today || b.status !== "scheduled"))
    .map((b) => ({ ...b, serviceName: data.services.find((s) => s.id === b.serviceId)?.name || "Session" }))
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
}

function ClientsTab({ data, persist, gigJobs, gigJobId, setGigJobId }) {
  const [section, setSection] = useState("clients"); // 'clients' | 'groups'
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(null);
  const [viewingClientId, setViewingClientId] = useState(null);
  const [statusFilter, setStatusFilter] = useState("active"); // 'active' | 'archived' | 'all'
  const [sortBy, setSortBy] = useState("recent"); // 'recent' | 'loyalty'
  const [viewingGroupId, setViewingGroupId] = useState(null);
  const [editingGroup, setEditingGroup] = useState(null);

  if (gigJobs.length === 0) return <EmptyState text="Clients belong to a 'Gig / Clients' job. Add one from the Jobs tab first." />;

  const clients = data.clients.filter((c) => c.jobId === gigJobId);
  const filtered = clients
    .filter((c) => c.name.toLowerCase().includes(query.toLowerCase()) || c.email.toLowerCase().includes(query.toLowerCase()))
    .filter((c) => (statusFilter === "active" ? !c.archived : statusFilter === "archived" ? c.archived : true));

  const save = (client) => {
    const exists = data.clients.some((c) => c.id === client.id);
    const clients2 = exists ? data.clients.map((c) => (c.id === client.id ? client : c)) : [...data.clients, client];
    persist({ ...data, clients: clients2 });
    setEditing(null);
  };
  const remove = (id) => {
    persist({ ...data, clients: data.clients.filter((c) => c.id !== id) });
    if (viewingClientId === id) setViewingClientId(null);
  };
  const toggleArchive = (id) => persist({ ...data, clients: data.clients.map((c) => (c.id === id ? { ...c, archived: !c.archived } : c)) });

  const groups = (data.groups || []).filter((g) => g.jobId === gigJobId);
  const saveGroup = (group) => {
    const exists = groups.some((g) => g.id === group.id);
    const next = exists ? (data.groups || []).map((g) => (g.id === group.id ? group : g)) : [...(data.groups || []), group];
    persist({ ...data, groups: next });
    setEditingGroup(null);
  };
  const removeGroup = (id) => {
    persist({ ...data, groups: (data.groups || []).filter((g) => g.id !== id) });
    if (viewingGroupId === id) setViewingGroupId(null);
  };
  const toggleGroupArchive = (id) => persist({ ...data, groups: (data.groups || []).map((g) => (g.id === id ? { ...g, archived: !g.archived } : g)) });

  const viewingClient = viewingClientId ? data.clients.find((c) => c.id === viewingClientId) : null;
  if (viewingClient) {
    return (
      <ClientProfile
        client={viewingClient}
        data={data}
        persist={persist}
        onBack={() => setViewingClientId(null)}
        onEdit={() => setEditing(viewingClient)}
        onDelete={() => remove(viewingClient.id)}
        onArchive={() => toggleArchive(viewingClient.id)}
      />
    );
  }

  const viewingGroup = viewingGroupId ? groups.find((g) => g.id === viewingGroupId) : null;
  if (viewingGroup) {
    return (
      <GroupProfile
        group={viewingGroup}
        data={data}
        persist={persist}
        onBack={() => setViewingGroupId(null)}
        onEdit={() => setEditingGroup(viewingGroup)}
        onDelete={() => removeGroup(viewingGroup.id)}
        onArchive={() => toggleGroupArchive(viewingGroup.id)}
      />
    );
  }

  const needsFollowUp = clients.filter((c) => !c.archived).map((c) => ({ client: c, stats: computeClientStats(c.id, data) })).filter((x) => x.stats.needsFollowUp);

  const rankedClients = [...filtered].sort((a, b) => {
    if (sortBy === "loyalty") return computeLoyaltyScore(b.id, data) - computeLoyaltyScore(a.id, data);
    return (b.createdAt || "").localeCompare(a.createdAt || "");
  });

  return (
    <div>
      <div className="flex items-center gap-2 mb-4">
        <div className="flex gap-1 bg-white border border-slate-200 rounded-lg p-1">
          {[["clients", "Clients"], ["groups", "Groups"]].map(([id, label]) => (
            <button key={id} onClick={() => setSection(id)} className={`text-xs font-medium px-3 py-1.5 rounded-md ${section === id ? "bg-slate-900 text-white" : "text-slate-500"}`}>{label}</button>
          ))}
        </div>
      </div>

      {section === "clients" ? (
        <>
          <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <GigJobSelector gigJobs={gigJobs} gigJobId={gigJobId} setGigJobId={setGigJobId} />
              <div className="relative">
                <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search clients…" className={`${inputCls} pl-8 w-48`} />
              </div>
              <div className="flex gap-1 bg-white border border-slate-200 rounded-lg p-1">
                {["active", "archived", "all"].map((f) => (
                  <button key={f} onClick={() => setStatusFilter(f)} className={`text-xs font-medium px-3 py-1.5 rounded-md capitalize ${statusFilter === f ? "bg-slate-900 text-white" : "text-slate-500"}`}>{f}</button>
                ))}
              </div>
              <div className="flex gap-1 bg-white border border-slate-200 rounded-lg p-1">
                {[["recent", "Recent"], ["loyalty", "Loyalty"]].map(([id, label]) => (
                  <button key={id} onClick={() => setSortBy(id)} className={`text-xs font-medium px-3 py-1.5 rounded-md ${sortBy === id ? "bg-slate-900 text-white" : "text-slate-500"}`}>{label}</button>
                ))}
              </div>
            </div>
            <button onClick={() => setEditing("new")} className="flex items-center gap-1.5 bg-slate-900 text-white text-sm font-medium px-3.5 py-2 rounded-lg hover:bg-slate-800"><Plus size={15} /> Add client</button>
          </div>

          {needsFollowUp.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-4">
              <h3 className="text-sm font-semibold text-amber-800 mb-2">Needs a follow-up</h3>
              <div className="space-y-1.5">
                {needsFollowUp.map(({ client, stats }) => (
                  <button key={client.id} onClick={() => setViewingClientId(client.id)} className="w-full flex items-center justify-between text-sm text-left hover:underline">
                    <span className="text-amber-900">{client.name}</span>
                    <span className="text-xs text-amber-600">{stats.daysSinceLast} days since last session</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {rankedClients.length === 0 ? (
            <EmptyState text="No clients here." cta="Add your first client" onClick={() => setEditing("new")} />
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
              {rankedClients.map((c, i) => {
                const stats = computeClientStats(c.id, data);
                const loyalty = computeLoyaltyScore(c.id, data);
                return (
                  <div key={c.id} className={`flex items-center gap-3 px-4 py-3 hover:bg-slate-50 cursor-pointer ${c.archived ? "opacity-50" : ""}`} onClick={() => setViewingClientId(c.id)}>
                    {sortBy === "loyalty" && <span className="text-xs font-semibold text-slate-300 w-5 shrink-0">#{i + 1}</span>}
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-sm text-slate-900 flex items-center gap-2">
                        {c.name}
                        {c.archived && <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500">Archived</span>}
                        {stats.needsFollowUp && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" title="Needs follow-up" />}
                      </div>
                      <div className="text-xs text-slate-500 truncate">{c.email} {c.phone && `· ${c.phone}`}</div>
                    </div>
                    {sortBy === "loyalty" && <div className="text-xs font-medium text-emerald-700 bg-emerald-50 rounded-full px-2 py-0.5 shrink-0">{loyalty} pts</div>}
                    <div className="text-xs text-slate-400 hidden sm:block">{stats.totalCompleted} sessions{stats.lastSessionDate ? ` · last ${fmtDate(stats.lastSessionDate)}` : ""}</div>
                    <button onClick={(e) => { e.stopPropagation(); setEditing(c); }} className="text-slate-400 hover:text-slate-700 p-1"><Pencil size={14} /></button>
                    <button onClick={(e) => { e.stopPropagation(); remove(c.id); }} className="text-slate-400 hover:text-red-600 p-1"><Trash2 size={14} /></button>
                  </div>
                );
              })}
            </div>
          )}
          {editing && <ClientForm client={editing === "new" ? null : editing} jobId={gigJobId} onSave={save} onClose={() => setEditing(null)} />}
        </>
      ) : (
        <GroupsList
          data={data}
          gigJobs={gigJobs}
          gigJobId={gigJobId}
          setGigJobId={setGigJobId}
          groups={groups}
          onView={setViewingGroupId}
          onEdit={setEditingGroup}
          onArchive={toggleGroupArchive}
          onDelete={removeGroup}
          onAddNew={() => setEditingGroup("new")}
        />
      )}

      {editingGroup && <GroupForm group={editingGroup === "new" ? null : editingGroup} jobId={gigJobId} clients={clients} onSave={saveGroup} onClose={() => setEditingGroup(null)} />}
    </div>
  );
}

function GroupsList({ data, gigJobs, gigJobId, setGigJobId, groups, onView, onEdit, onArchive, onDelete, onAddNew }) {
  const [statusFilter, setStatusFilter] = useState("active");
  const [sortBy, setSortBy] = useState("recent");

  const filtered = groups.filter((g) => (statusFilter === "active" ? !g.archived : statusFilter === "archived" ? g.archived : true));
  const ranked = [...filtered].sort((a, b) => {
    if (sortBy === "loyalty") return computeGroupStats(b.id, data).loyaltyScore - computeGroupStats(a.id, data).loyaltyScore;
    return (b.createdAt || "").localeCompare(a.createdAt || "");
  });

  return (
    <div>
      <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <GigJobSelector gigJobs={gigJobs} gigJobId={gigJobId} setGigJobId={setGigJobId} />
          <div className="flex gap-1 bg-white border border-slate-200 rounded-lg p-1">
            {["active", "archived", "all"].map((f) => (
              <button key={f} onClick={() => setStatusFilter(f)} className={`text-xs font-medium px-3 py-1.5 rounded-md capitalize ${statusFilter === f ? "bg-slate-900 text-white" : "text-slate-500"}`}>{f}</button>
            ))}
          </div>
          <div className="flex gap-1 bg-white border border-slate-200 rounded-lg p-1">
            {[["recent", "Recent"], ["loyalty", "Loyalty"]].map(([id, label]) => (
              <button key={id} onClick={() => setSortBy(id)} className={`text-xs font-medium px-3 py-1.5 rounded-md ${sortBy === id ? "bg-slate-900 text-white" : "text-slate-500"}`}>{label}</button>
            ))}
          </div>
        </div>
        <button onClick={onAddNew} className="flex items-center gap-1.5 bg-slate-900 text-white text-sm font-medium px-3.5 py-2 rounded-lg hover:bg-slate-800"><Plus size={15} /> Add group</button>
      </div>

      {ranked.length === 0 ? (
        <EmptyState text="No groups here. Groups are named cohorts (a recurring class roster) you can archive, track loyalty for, and attach expenses to." cta="Add a group" onClick={onAddNew} />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
          {ranked.map((g, i) => {
            const stats = computeGroupStats(g.id, data);
            return (
              <div key={g.id} className={`flex items-center gap-3 px-4 py-3 hover:bg-slate-50 cursor-pointer ${g.archived ? "opacity-50" : ""}`} onClick={() => onView(g.id)}>
                {sortBy === "loyalty" && <span className="text-xs font-semibold text-slate-300 w-5 shrink-0">#{i + 1}</span>}
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-sm text-slate-900 flex items-center gap-2">
                    {g.name}
                    {g.archived && <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500">Archived</span>}
                  </div>
                  <div className="text-xs text-slate-500">{stats.memberCount} member{stats.memberCount === 1 ? "" : "s"} · {stats.distinctOccurrences} session{stats.distinctOccurrences === 1 ? "" : "s"} held</div>
                </div>
                {sortBy === "loyalty" && <div className="text-xs font-medium text-emerald-700 bg-emerald-50 rounded-full px-2 py-0.5 shrink-0">{stats.loyaltyScore} pts</div>}
                <button onClick={(e) => { e.stopPropagation(); onEdit(g); }} className="text-slate-400 hover:text-slate-700 p-1"><Pencil size={14} /></button>
                <button onClick={(e) => { e.stopPropagation(); onDelete(g.id); }} className="text-slate-400 hover:text-red-600 p-1"><Trash2 size={14} /></button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function GroupForm({ group, jobId, clients, onSave, onClose }) {
  const [form, setForm] = useState(group || { id: uid(), jobId, name: "", memberClientIds: [], archived: false, createdAt: todayStr() });
  const toggleMember = (id) => setForm((f) => ({ ...f, memberClientIds: f.memberClientIds.includes(id) ? f.memberClientIds.filter((x) => x !== id) : [...f.memberClientIds, id] }));

  return (
    <Modal title={group ? "Edit group" : "Add group"} onClose={onClose}>
      <Field label="Group name"><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Tuesday Bootcamp Crew" /></Field>
      <Field label="Members">
        <div className="border border-slate-300 rounded-lg max-h-40 overflow-y-auto p-2 space-y-1">
          {clients.length === 0 && <span className="text-xs text-slate-400">Add clients first</span>}
          {clients.map((c) => (
            <label key={c.id} className="flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={form.memberClientIds.includes(c.id)} onChange={() => toggleMember(c.id)} />
              {c.name}
            </label>
          ))}
        </div>
      </Field>
      <button disabled={!form.name.trim()} onClick={() => onSave(form)} className="w-full bg-slate-900 text-white text-sm font-medium py-2.5 rounded-lg disabled:opacity-40 mt-1">Save group</button>
    </Modal>
  );
}

function GroupProfile({ group, data, persist, onBack, onEdit, onDelete, onArchive }) {
  const stats = computeGroupStats(group.id, data);
  const members = (group.memberClientIds || []).map((id) => data.clients.find((c) => c.id === id)).filter(Boolean);
  const sessions = data.bookings.filter((b) => b.groupRecordId === group.id).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  const expenses = data.expenses.filter((e) => e.groupRecordId === group.id);
  const totalExpenses = expenses.reduce((s, e) => s + Number(e.amount), 0);

  return (
    <div>
      <button onClick={onBack} className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900 mb-4"><ChevronLeft size={15} /> All groups</button>

      <div className="flex items-start justify-between mb-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">{group.name} {group.archived && <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">Archived</span>}</h2>
          <div className="text-sm text-slate-500">{stats.memberCount} member{stats.memberCount === 1 ? "" : "s"}</div>
        </div>
        <div className="flex gap-2">
          <button onClick={onEdit} className="text-xs font-medium border border-slate-200 rounded-lg px-3 py-1.5 hover:bg-slate-50 flex items-center gap-1"><Pencil size={12} /> Edit</button>
          <button onClick={onArchive} className="text-xs font-medium border border-slate-200 rounded-lg px-3 py-1.5 hover:bg-slate-50">{group.archived ? "Unarchive" : "Archive"}</button>
          <button onClick={onDelete} className="text-xs font-medium border border-slate-200 rounded-lg px-3 py-1.5 hover:bg-red-50 hover:text-red-600 flex items-center gap-1"><Trash2 size={12} /> Delete</button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <StatCard label="Loyalty score" value={`${stats.loyaltyScore} pts`} icon={Star} />
        <StatCard label="Sessions held" value={stats.distinctOccurrences} icon={CalendarDays} />
        <StatCard label="Attendance rate" value={stats.attendanceRate === null ? "—" : `${Math.round(stats.attendanceRate * 100)}%`} icon={Check} />
        <StatCard label="Linked expenses" value={fmtMoney(totalExpenses)} sub={`${expenses.length} logged`} icon={Wallet} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div>
          <h3 className="text-sm font-semibold text-slate-700 mb-3">Members</h3>
          <div className="space-y-2">
            {members.map((c) => (
              <div key={c.id} className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-700">{c.name}</div>
            ))}
          </div>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-slate-700 mb-3">Session history</h3>
          {sessions.length === 0 ? (
            <EmptyState text="No sessions logged for this group yet." />
          ) : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
              {sessions.map((b) => {
                const client = data.clients.find((c) => c.id === b.clientId);
                const service = data.services.find((s) => s.id === b.serviceId);
                return (
                  <div key={b.id} className="bg-white border border-slate-200 rounded-lg px-3 py-2 flex items-center justify-between text-sm">
                    <span>{fmtDate(b.date)} · {client?.name || "Unknown"} · {service?.name || "Session"}</span>
                    <StatusPill status={b.status} />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ClientProfile({ client, data, persist, onBack, onEdit, onDelete, onArchive }) {
  const [goalModal, setGoalModal] = useState(null); // "new" | goal
  const [checkinFor, setCheckinFor] = useState(null); // goal
  const [recordModal, setRecordModal] = useState(null); // "new" | record
  const [enrollCourseId, setEnrollCourseId] = useState("");
  const [bookingStep, setBookingStep] = useState(null); // { enrollment, course, step, stepIndex }

  const stats = computeClientStats(client.id, data);
  const history = clientSessionHistory(client.id, data);
  const goals = client.goals || [];
  const progressRecords = client.progressRecords || [];
  const serviceById = (id) => data.services.find((s) => s.id === id);
  const jobCourses = data.courses.filter((c) => c.jobId === client.jobId);
  const myEnrollments = data.enrollments.filter((e) => e.clientId === client.id);

  const updateClient = (patch) => persist({ ...data, clients: data.clients.map((c) => (c.id === client.id ? { ...c, ...patch } : c)) });

  const enrollInCourse = (courseId) => {
    if (!courseId) return;
    const enrollment = { id: uid(), jobId: client.jobId, clientId: client.id, courseId, currentStepIndex: 0, status: "active", startedAt: todayStr() };
    persist({ ...data, enrollments: [...data.enrollments, enrollment] });
    setEnrollCourseId("");
  };
  const unenroll = (enrollmentId) => persist({ ...data, enrollments: data.enrollments.filter((e) => e.id !== enrollmentId) });
  const openBookNextStep = (enrollment) => {
    const course = data.courses.find((c) => c.id === enrollment.courseId);
    const step = course?.steps[enrollment.currentStepIndex];
    if (!course || !step) return;
    setBookingStep({ enrollment, course, step, stepIndex: enrollment.currentStepIndex });
  };
  const saveCourseBooking = (result) => {
    if (!bookingStep) return;
    const { enrollment, course, stepIndex } = bookingStep;
    const nextIndex = stepIndex + 1;
    const nextStatus = nextIndex >= course.steps.length ? "completed" : "active";
    const tag = (b) => { const { kind, ...rest } = b; return { ...rest, courseId: course.id, enrollmentId: enrollment.id, courseStepIndex: stepIndex }; };
    const newBookings = result.__series ? result.instances.map(tag) : [tag(result)];
    persist({
      ...data,
      bookings: [...data.bookings, ...newBookings],
      enrollments: data.enrollments.map((e) => (e.id === enrollment.id ? { ...e, currentStepIndex: nextIndex, status: nextStatus } : e)),
    });
    setBookingStep(null);
  };

  const saveGoal = (goal) => {
    const exists = goals.some((g) => g.id === goal.id);
    const nextGoals = exists ? goals.map((g) => (g.id === goal.id ? goal : g)) : [...goals, goal];
    updateClient({ goals: nextGoals });
    setGoalModal(null);
  };
  const removeGoal = (id) => updateClient({ goals: goals.filter((g) => g.id !== id) });

  const addCheckin = (goalId, checkin) => {
    const nextGoals = goals.map((g) => (g.id === goalId ? { ...g, checkins: [...(g.checkins || []), checkin] } : g));
    updateClient({ goals: nextGoals });
    setCheckinFor(null);
  };

  const saveRecord = (record) => {
    const exists = progressRecords.some((r) => r.id === record.id);
    const next = exists ? progressRecords.map((r) => (r.id === record.id ? record : r)) : [...progressRecords, record];
    updateClient({ progressRecords: next });
    setRecordModal(null);
  };
  const removeRecord = (id) => updateClient({ progressRecords: progressRecords.filter((r) => r.id !== id) });

  return (
    <div>
      <button onClick={onBack} className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900 mb-4"><ChevronLeft size={15} /> All clients</button>

      <div className="flex items-start justify-between mb-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">{client.name} {client.archived && <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">Archived</span>}</h2>
          <div className="text-sm text-slate-500">{client.email} {client.phone && `· ${client.phone}`}</div>
        </div>
        <div className="flex gap-2">
          <button onClick={onEdit} className="text-xs font-medium border border-slate-200 rounded-lg px-3 py-1.5 hover:bg-slate-50 flex items-center gap-1"><Pencil size={12} /> Edit</button>
          <button onClick={onArchive} className="text-xs font-medium border border-slate-200 rounded-lg px-3 py-1.5 hover:bg-slate-50">{client.archived ? "Unarchive" : "Archive"}</button>
          <button onClick={onDelete} className="text-xs font-medium border border-slate-200 rounded-lg px-3 py-1.5 hover:bg-red-50 hover:text-red-600 flex items-center gap-1"><Trash2 size={12} /> Delete</button>
        </div>
      </div>

      {(client.allergies || client.preferences || client.patchTestDate || client.guardianName) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
          {(client.allergies || client.preferences || client.patchTestDate) && (
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <h4 className="text-xs font-semibold text-slate-500 mb-2">Preferences</h4>
              {client.allergies && (
                <div className="flex items-start gap-1.5 text-sm text-amber-700 bg-amber-50 rounded-md px-2 py-1.5 mb-2">
                  <AlertCircle size={13} className="mt-0.5 shrink-0" /> <span>{client.allergies}</span>
                </div>
              )}
              {client.preferences && <p className="text-sm text-slate-600 mb-2">{client.preferences}</p>}
              {client.patchTestDate && <div className="text-xs text-slate-400">Patch test: {fmtDate(client.patchTestDate)}</div>}
            </div>
          )}
          {client.guardianName && (
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <h4 className="text-xs font-semibold text-slate-500 mb-2">Guardian contact</h4>
              <div className="text-sm text-slate-700">{client.guardianName}</div>
              <div className="text-xs text-slate-400">{client.guardianEmail} {client.guardianPhone && `· ${client.guardianPhone}`}</div>
            </div>
          )}
        </div>
      )}

      {stats.needsFollowUp && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2.5 mb-5 text-sm text-amber-800">
          It's been {stats.daysSinceLast} days since their last session and nothing's on the books — might be worth reaching out.
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4 mb-5">
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-1.5"><GraduationCap size={15} /> Course</h3>
          {jobCourses.length > 0 && (
            <div className="flex items-center gap-2">
              <select className="text-xs border border-slate-200 rounded-md px-2 py-1.5 bg-white" value={enrollCourseId} onChange={(e) => setEnrollCourseId(e.target.value)}>
                <option value="">Enroll in a course…</option>
                {jobCourses.filter((c) => !myEnrollments.some((e) => e.courseId === c.id && e.status === "active")).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button onClick={() => enrollInCourse(enrollCourseId)} disabled={!enrollCourseId} className="text-xs font-medium bg-slate-900 text-white px-2.5 py-1.5 rounded-md disabled:opacity-40">Enroll</button>
            </div>
          )}
        </div>
        {jobCourses.length === 0 ? (
          <p className="text-xs text-slate-400">No courses set up for this job yet — add one under Services & Packages → Courses.</p>
        ) : myEnrollments.length === 0 ? (
          <p className="text-sm text-slate-400">Not enrolled in a course.</p>
        ) : (
          <div className="space-y-3">
            {myEnrollments.map((en) => {
              const course = data.courses.find((c) => c.id === en.courseId);
              if (!course) return null;
              return (
                <div key={en.id} className="border border-slate-100 rounded-lg p-3">
                  <div className="flex items-center justify-between mb-2 flex-wrap gap-1">
                    <span className="text-sm font-medium text-slate-800">{course.name}</span>
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${en.status === "completed" ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"}`}>
                      {en.status === "completed" ? "Completed" : `Step ${Math.min(en.currentStepIndex + 1, course.steps.length)} of ${course.steps.length}`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {course.steps.map((step, i) => (
                      <span key={step.id} className={`text-[11px] font-medium px-2 py-0.5 rounded-full flex items-center gap-1 ${i < en.currentStepIndex ? "bg-emerald-50 text-emerald-700" : i === en.currentStepIndex && en.status === "active" ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-500"}`}>
                        {i < en.currentStepIndex && <Check size={10} />}
                        {i + 1}. {step.label || serviceById(step.serviceId)?.name || "Session"}
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    {en.status === "active" && <button onClick={() => openBookNextStep(en)} className="text-xs font-medium bg-slate-900 text-white px-2.5 py-1.5 rounded-md hover:bg-slate-800">Book next session</button>}
                    {en.status === "completed" && <button onClick={() => enrollInCourse(en.courseId)} className="text-xs font-medium border border-slate-200 rounded-md px-2.5 py-1.5 hover:bg-slate-50">Start again</button>}
                    <button onClick={() => unenroll(en.id)} className="text-xs font-medium text-slate-500 hover:text-red-600">Unenroll</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-6">
        <StatCard label="Loyalty score" value={`${computeLoyaltyScore(client.id, data)} pts`} icon={Star} />
        <StatCard label="Sessions completed" value={stats.totalCompleted} icon={Check} />
        <StatCard label="Attendance rate" value={stats.attendanceRate === null ? "—" : `${Math.round(stats.attendanceRate * 100)}%`} icon={Users} />
        <StatCard label="Current streak" value={stats.streak} sub="consecutive attended" icon={Repeat} />
        <StatCard label="Last session" value={stats.lastSessionDate ? fmtDate(stats.lastSessionDate) : "—"} icon={CalendarDays} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-700">Goals</h3>
            <button onClick={() => setGoalModal("new")} className="text-xs font-medium text-slate-500 hover:text-slate-900 flex items-center gap-1"><Plus size={12} /> Add goal</button>
          </div>
          {goals.length === 0 ? (
            <EmptyState text="No goals set yet." cta="Add a goal" onClick={() => setGoalModal("new")} />
          ) : (
            <div className="space-y-3">
              {goals.map((g) => (
                <div key={g.id} className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-sm font-medium text-slate-800">{g.title}</div>
                      <div className="text-xs text-slate-400">{g.target && `Target: ${g.target}`} {g.targetDate && `· by ${fmtDate(g.targetDate)}`}</div>
                    </div>
                    <div className="flex gap-1">
                      <button onClick={() => setGoalModal(g)} className="text-slate-400 hover:text-slate-700 p-1"><Pencil size={12} /></button>
                      <button onClick={() => removeGoal(g.id)} className="text-slate-400 hover:text-red-600 p-1"><Trash2 size={12} /></button>
                    </div>
                  </div>
                  <div className="mt-2">
                    {(g.checkins || []).length > 0 && (
                      <div className="space-y-1 mb-2">
                        {[...g.checkins].sort((a, b) => b.date.localeCompare(a.date)).map((c) => (
                          <div key={c.id} className="text-xs text-slate-500 flex gap-2">
                            <span className="text-slate-400">{fmtDate(c.date)}</span>
                            {c.value && <span className="font-medium text-slate-700">{c.value}</span>}
                            {c.note && <span className="text-slate-400">— {c.note}</span>}
                          </div>
                        ))}
                      </div>
                    )}
                    <button onClick={() => setCheckinFor(g)} className="text-xs font-medium text-slate-500 hover:text-slate-900 underline underline-offset-2">Add check-in</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between mb-3 mt-6">
            <h3 className="text-sm font-semibold text-slate-700">Progress records</h3>
            <button onClick={() => setRecordModal("new")} className="text-xs font-medium text-slate-500 hover:text-slate-900 flex items-center gap-1"><Plus size={12} /> Add record</button>
          </div>
          <p className="text-xs text-slate-400 mb-3 -mt-2">Periodic checkups, tests, or measurements — independent of any specific goal.</p>
          {progressRecords.length === 0 ? (
            <EmptyState text="No progress records yet." cta="Add a record" onClick={() => setRecordModal("new")} />
          ) : (
            <div className="space-y-2">
              {[...progressRecords].sort((a, b) => b.date.localeCompare(a.date)).map((r) => (
                <div key={r.id} className="bg-white border border-slate-200 rounded-lg px-3 py-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-800 flex items-center gap-2 flex-wrap">
                      <span>{r.type}</span>
                      {r.value && <span className="text-xs font-medium text-emerald-700 bg-emerald-50 rounded-full px-2 py-0.5">{r.value}</span>}
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">{fmtDate(r.date)}</div>
                    {r.notes && <p className="text-sm text-slate-600 mt-1">{r.notes}</p>}
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <button onClick={() => setRecordModal(r)} className="text-slate-400 hover:text-slate-700 p-1"><Pencil size={12} /></button>
                    <button onClick={() => removeRecord(r.id)} className="text-slate-400 hover:text-red-600 p-1"><Trash2 size={12} /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <h3 className="text-sm font-semibold text-slate-700 mb-1">Session history</h3>
          <p className="text-xs text-slate-400 mb-3">Every past session, so you can see which courses or lessons they've actually done.</p>
          {history.length === 0 ? (
            <EmptyState text="No past sessions yet." />
          ) : (
            <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
              {history.map((b) => (
                <div key={b.id} className="bg-white border border-slate-200 rounded-lg px-3 py-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                    <span>{fmtDate(b.date)} · {b.serviceName}{b.groupId && " · group"}</span>
                    <StatusPill status={b.status} />
                  </div>
                  {b.notes && <p className="text-sm text-slate-700">{b.notes}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {goalModal && <GoalForm goal={goalModal === "new" ? null : goalModal} onSave={saveGoal} onClose={() => setGoalModal(null)} />}
      {checkinFor && <CheckinForm goal={checkinFor} onSave={(checkin) => addCheckin(checkinFor.id, checkin)} onClose={() => setCheckinFor(null)} />}
      {recordModal && <ProgressRecordForm record={recordModal === "new" ? null : recordModal} onSave={saveRecord} onClose={() => setRecordModal(null)} />}
      {bookingStep && (
        <EventForm
          data={data}
          prefill={{ jobId: client.jobId, clientId: client.id, serviceId: bookingStep.step.serviceId }}
          onSave={saveCourseBooking}
          onClose={() => setBookingStep(null)}
        />
      )}
    </div>
  );
}

function ProgressRecordForm({ record, onSave, onClose }) {
  const [form, setForm] = useState(record || { id: uid(), date: todayStr(), type: "Monthly checkup", value: "", notes: "" });
  return (
    <Modal title={record ? "Edit progress record" : "Add progress record"} onClose={onClose}>
      <Field label="Type">
        <input className={inputCls} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} placeholder="e.g. Monthly checkup, Practice test, Measurement" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date"><input type="date" className={inputCls} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
        <Field label="Value (optional)"><input className={inputCls} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder="e.g. 162 lbs, 82%, 5/10 reps" /></Field>
      </div>
      <Field label="Notes"><textarea className={inputCls} rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
      <button disabled={!form.type.trim()} onClick={() => onSave(form)} className="w-full bg-slate-900 text-white text-sm font-medium py-2.5 rounded-lg disabled:opacity-40">Save record</button>
    </Modal>
  );
}

function GoalForm({ goal, onSave, onClose }) {
  const [form, setForm] = useState(goal || { id: uid(), title: "", target: "", targetDate: "", checkins: [] });
  return (
    <Modal title={goal ? "Edit goal" : "Add goal"} onClose={onClose}>
      <Field label="Goal"><input className={inputCls} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Run a 5k, lose 15 lbs, deadlift 200lbs" /></Field>
      <Field label="Target (optional)"><input className={inputCls} value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} placeholder="e.g. 150 lbs, sub-30min" /></Field>
      <Field label="Target date (optional)"><input type="date" className={inputCls} value={form.targetDate} onChange={(e) => setForm({ ...form, targetDate: e.target.value })} /></Field>
      <button disabled={!form.title.trim()} onClick={() => onSave(form)} className="w-full bg-slate-900 text-white text-sm font-medium py-2.5 rounded-lg disabled:opacity-40">Save goal</button>
    </Modal>
  );
}

function CheckinForm({ goal, onSave, onClose }) {
  const [form, setForm] = useState({ id: uid(), date: todayStr(), value: "", note: "" });
  return (
    <Modal title={`Check-in — ${goal.title}`} onClose={onClose}>
      <Field label="Date"><input type="date" className={inputCls} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
      <Field label="Value (optional)"><input className={inputCls} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder="e.g. 162 lbs, 32min 5k" /></Field>
      <Field label="Note (optional)"><textarea className={inputCls} rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
      <button onClick={() => onSave(form)} className="w-full bg-slate-900 text-white text-sm font-medium py-2.5 rounded-lg">Save check-in</button>
    </Modal>
  );
}

function ClientForm({ client, jobId, onSave, onClose }) {
  const [form, setForm] = useState(client || { id: uid(), jobId, name: "", email: "", phone: "", notes: "", goals: [], progressRecords: [], allergies: "", preferences: "", patchTestDate: "", guardianName: "", guardianEmail: "", guardianPhone: "", createdAt: todayStr() });
  const [showMore, setShowMore] = useState(!!(client?.allergies || client?.preferences || client?.patchTestDate || client?.guardianName));

  return (
    <Modal title={client ? "Edit client" : "Add client"} onClose={onClose} wide>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name"><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Phone"><input className={inputCls} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
      </div>
      <Field label="Email"><input className={inputCls} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
      <Field label="Notes"><textarea className={inputCls} rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>

      <button type="button" onClick={() => setShowMore((v) => !v)} className="text-xs font-medium text-slate-500 hover:text-slate-900 underline underline-offset-2 mb-3">
        {showMore ? "Hide" : "Show"} preferences & guardian contact
      </button>

      {showMore && (
        <div className="bg-slate-50 rounded-lg p-3 mb-3 space-y-3">
          <div>
            <span className="block text-xs font-medium text-slate-500 mb-2">Preferences (useful for beauty: color formulas, product notes; for education: learning style, materials)</span>
            <Field label="Allergies / sensitivities"><input className={inputCls} value={form.allergies} onChange={(e) => setForm({ ...form, allergies: e.target.value })} placeholder="e.g. sensitive to PPD, latex allergy" /></Field>
            <Field label="Formula / preference notes"><textarea className={inputCls} rows={2} value={form.preferences} onChange={(e) => setForm({ ...form, preferences: e.target.value })} placeholder="e.g. 6N base + 2 pumps 20vol, prefers visual learning aids" /></Field>
            <Field label="Patch test date (if applicable)"><input type="date" className={inputCls} value={form.patchTestDate} onChange={(e) => setForm({ ...form, patchTestDate: e.target.value })} /></Field>
          </div>
          <div className="border-t border-slate-200 pt-3">
            <span className="block text-xs font-medium text-slate-500 mb-2">Guardian / secondary contact (for minors or billing on someone else's behalf)</span>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Guardian name"><input className={inputCls} value={form.guardianName} onChange={(e) => setForm({ ...form, guardianName: e.target.value })} /></Field>
              <Field label="Guardian phone"><input className={inputCls} value={form.guardianPhone} onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })} /></Field>
            </div>
            <Field label="Guardian email"><input className={inputCls} value={form.guardianEmail} onChange={(e) => setForm({ ...form, guardianEmail: e.target.value })} /></Field>
          </div>
        </div>
      )}

      <button disabled={!form.name.trim()} onClick={() => onSave({ goals: [], progressRecords: [], ...form })} className="w-full bg-slate-900 text-white text-sm font-medium py-2.5 rounded-lg disabled:opacity-40">Save client</button>
    </Modal>
  );
}

/* ---------------- catalog (scoped to a gig job) ---------------- */

function CatalogTab({ data, persist, gigJobs, gigJobId, setGigJobId }) {
  const [section, setSection] = useState("services");
  const [editing, setEditing] = useState(null);

  if (gigJobs.length === 0) return <EmptyState text="Services & packages belong to a 'Gig / Clients' job. Add one from the Jobs tab first." />;

  const services = data.services.filter((s) => s.jobId === gigJobId);
  const packages = data.packages.filter((p) => p.jobId === gigJobId);
  const courses = data.courses.filter((c) => c.jobId === gigJobId);
  const serviceById = (id) => data.services.find((s) => s.id === id);

  const saveService = (service) => {
    const exists = data.services.some((s) => s.id === service.id);
    persist({ ...data, services: exists ? data.services.map((s) => (s.id === service.id ? service : s)) : [...data.services, service] });
    setEditing(null);
  };
  const removeService = (id) => persist({ ...data, services: data.services.filter((s) => s.id !== id) });
  const savePackage = (pkg) => {
    const exists = data.packages.some((p) => p.id === pkg.id);
    persist({ ...data, packages: exists ? data.packages.map((p) => (p.id === pkg.id ? pkg : p)) : [...data.packages, pkg] });
    setEditing(null);
  };
  const removePackage = (id) => persist({ ...data, packages: data.packages.filter((p) => p.id !== id) });
  const saveCourse = (course) => {
    const exists = data.courses.some((c) => c.id === course.id);
    persist({ ...data, courses: exists ? data.courses.map((c) => (c.id === course.id ? course : c)) : [...data.courses, course] });
    setEditing(null);
  };
  const removeCourse = (id) => persist({ ...data, courses: data.courses.filter((c) => c.id !== id), enrollments: data.enrollments.filter((e) => e.courseId !== id) });

  const addLabel = section === "services" ? "Add service" : section === "packages" ? "Add package" : "Add course";

  return (
    <div>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <GigJobSelector gigJobs={gigJobs} gigJobId={gigJobId} setGigJobId={setGigJobId} />
          <div className="flex gap-1 bg-white border border-slate-200 rounded-lg p-1">
            {[["services", "Services"], ["packages", "Packages"], ["courses", "Courses"]].map(([id, label]) => (
              <button key={id} onClick={() => setSection(id)} className={`text-xs font-medium px-3 py-1.5 rounded-md ${section === id ? "bg-slate-900 text-white" : "text-slate-500"}`}>{label}</button>
            ))}
          </div>
        </div>
        <button onClick={() => setEditing("new")} className="flex items-center gap-1.5 bg-slate-900 text-white text-sm font-medium px-3.5 py-2 rounded-lg hover:bg-slate-800"><Plus size={15} /> {addLabel}</button>
      </div>

      {section === "services" && (
        services.length === 0 ? <EmptyState text="No services yet." cta="Add a service" onClick={() => setEditing("new")} /> : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {services.map((s) => (
              <div key={s.id} className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="font-medium text-sm">{s.name}</div>
                <div className="text-xs text-slate-500 mt-1 flex items-center gap-1"><Clock size={11} /> {s.duration} min · {fmtMoney(s.price)}</div>
                {s.depositType && s.depositType !== "none" && (
                  <div className="text-xs text-emerald-600 mt-0.5">Deposit: {fmtMoney(depositForService(s, s.price))}</div>
                )}
                <div className="flex gap-2 mt-3">
                  <button onClick={() => setEditing(s)} className="text-xs text-slate-500 hover:text-slate-900 flex items-center gap-1"><Pencil size={11} /> Edit</button>
                  <button onClick={() => removeService(s.id)} className="text-xs text-slate-500 hover:text-red-600 flex items-center gap-1"><Trash2 size={11} /> Remove</button>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {section === "packages" && (
        packages.length === 0 ? <EmptyState text="No packages yet." cta="Add a package" onClick={() => setEditing("new")} /> : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {packages.map((p) => (
              <div key={p.id} className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="font-medium text-sm">{p.name}</div>
                <div className="text-xs text-slate-500 mt-1">{p.sessions} sessions · {fmtMoney(p.price)} · valid {p.validityDays}d</div>
                <div className="flex gap-2 mt-3">
                  <button onClick={() => setEditing(p)} className="text-xs text-slate-500 hover:text-slate-900 flex items-center gap-1"><Pencil size={11} /> Edit</button>
                  <button onClick={() => removePackage(p.id)} className="text-xs text-slate-500 hover:text-red-600 flex items-center gap-1"><Trash2 size={11} /> Remove</button>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {section === "courses" && (
        courses.length === 0 ? (
          <EmptyState text="No courses yet. A course is a standardized sequence of sessions (e.g. an onboarding program or curriculum) you can enroll any client into." cta="Add a course" onClick={() => setEditing("new")} />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {courses.map((c) => (
              <div key={c.id} className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="font-medium text-sm">{c.name}</div>
                {c.description && <p className="text-xs text-slate-500 mt-1">{c.description}</p>}
                <div className="flex flex-wrap gap-1.5 mt-2.5">
                  {c.steps.map((step, i) => (
                    <span key={step.id} className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                      {i + 1}. {step.label || serviceById(step.serviceId)?.name || "Session"}
                    </span>
                  ))}
                </div>
                <div className="flex gap-2 mt-3">
                  <button onClick={() => setEditing(c)} className="text-xs text-slate-500 hover:text-slate-900 flex items-center gap-1"><Pencil size={11} /> Edit</button>
                  <button onClick={() => removeCourse(c.id)} className="text-xs text-slate-500 hover:text-red-600 flex items-center gap-1"><Trash2 size={11} /> Remove</button>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {editing && section === "services" && <ServiceForm service={editing === "new" ? null : editing} jobId={gigJobId} onSave={saveService} onClose={() => setEditing(null)} />}
      {editing && section === "packages" && <PackageForm pkg={editing === "new" ? null : editing} jobId={gigJobId} services={services} onSave={savePackage} onClose={() => setEditing(null)} />}
      {editing && section === "courses" && <CourseForm course={editing === "new" ? null : editing} jobId={gigJobId} services={services} onSave={saveCourse} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ServiceForm({ service, jobId, onSave, onClose }) {
  const [form, setForm] = useState(service || { id: uid(), jobId, name: "", duration: 60, price: 0, depositType: "none", depositValue: 0 });
  const previewDeposit = depositForService(form, form.price);

  return (
    <Modal title={service ? "Edit service" : "Add service"} onClose={onClose}>
      <Field label="Name"><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Duration (min)"><input type="number" className={inputCls} value={form.duration} onChange={(e) => setForm({ ...form, duration: Number(e.target.value) })} /></Field>
        <Field label="Price"><input type="number" className={inputCls} value={form.price} onChange={(e) => setForm({ ...form, price: Number(e.target.value) })} /></Field>
      </div>
      <div className="border-t border-slate-100 pt-3">
        <span className="block text-xs font-medium text-slate-500 mb-2">Deposit</span>
        <div className="flex gap-1.5 mb-3">
          {[["none", "No deposit"], ["fixed", "Fixed $"], ["percent", "% of price"]].map(([k, label]) => (
            <button type="button" key={k} onClick={() => setForm({ ...form, depositType: k })} className={`text-xs font-medium px-2.5 py-1.5 rounded-full border ${form.depositType === k ? "bg-slate-900 text-white border-transparent" : "border-slate-200 text-slate-500"}`}>{label}</button>
          ))}
        </div>
        {form.depositType !== "none" && (
          <Field label={form.depositType === "fixed" ? "Deposit amount ($)" : "Deposit (%)"}>
            <input type="number" className={inputCls} value={form.depositValue} onChange={(e) => setForm({ ...form, depositValue: Number(e.target.value) })} />
          </Field>
        )}
        {form.depositType !== "none" && (
          <p className="text-xs text-slate-400">Deposit required: {fmtMoney(previewDeposit)} on a {fmtMoney(form.price)} session</p>
        )}
      </div>
      <button disabled={!form.name.trim()} onClick={() => onSave(form)} className="w-full bg-slate-900 text-white text-sm font-medium py-2.5 rounded-lg disabled:opacity-40 mt-3">Save service</button>
    </Modal>
  );
}
function PackageForm({ pkg, jobId, services, onSave, onClose }) {
  const [form, setForm] = useState(pkg || { id: uid(), jobId, name: "", serviceId: services[0]?.id || "", sessions: 10, price: 0, validityDays: 90 });
  return (
    <Modal title={pkg ? "Edit package" : "Add package"} onClose={onClose}>
      <Field label="Name"><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Sessions"><input type="number" className={inputCls} value={form.sessions} onChange={(e) => setForm({ ...form, sessions: Number(e.target.value) })} /></Field>
        <Field label="Price"><input type="number" className={inputCls} value={form.price} onChange={(e) => setForm({ ...form, price: Number(e.target.value) })} /></Field>
        <Field label="Valid (days)"><input type="number" className={inputCls} value={form.validityDays} onChange={(e) => setForm({ ...form, validityDays: Number(e.target.value) })} /></Field>
      </div>
      <button disabled={!form.name.trim()} onClick={() => onSave(form)} className="w-full bg-slate-900 text-white text-sm font-medium py-2.5 rounded-lg disabled:opacity-40">Save package</button>
    </Modal>
  );
}

function CourseForm({ course, jobId, services, onSave, onClose }) {
  const [form, setForm] = useState(course || { id: uid(), jobId, name: "", description: "", steps: [] });

  const addStep = () => setForm((f) => ({ ...f, steps: [...f.steps, { id: uid(), serviceId: services[0]?.id || "", label: "" }] }));
  const updateStep = (id, patch) => setForm((f) => ({ ...f, steps: f.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  const removeStep = (id) => setForm((f) => ({ ...f, steps: f.steps.filter((s) => s.id !== id) }));
  const moveStep = (index, dir) => setForm((f) => {
    const steps = [...f.steps];
    const target = index + dir;
    if (target < 0 || target >= steps.length) return f;
    [steps[index], steps[target]] = [steps[target], steps[index]];
    return { ...f, steps };
  });

  return (
    <Modal title={course ? "Edit course" : "Add course"} onClose={onClose} wide>
      <Field label="Name"><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. New Client Onboarding, SAT Prep Program" /></Field>
      <Field label="Description (optional)"><textarea className={inputCls} rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>

      <div className="border-t border-slate-100 pt-3">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-medium text-slate-500">Steps — standardized sessions in order</span>
          <button type="button" onClick={addStep} disabled={services.length === 0} className="text-xs font-medium text-slate-500 hover:text-slate-900 flex items-center gap-1 disabled:opacity-40"><Plus size={12} /> Add step</button>
        </div>
        {services.length === 0 && <p className="text-xs text-amber-600 mb-2">Add a service first — course steps are built from your standardized services.</p>}
        {form.steps.length === 0 ? (
          <p className="text-sm text-slate-400">No steps yet.</p>
        ) : (
          <div className="space-y-2">
            {form.steps.map((step, i) => (
              <div key={step.id} className="flex items-center gap-2 bg-slate-50 rounded-lg px-2.5 py-2">
                <span className="text-xs font-semibold text-slate-400 w-4 shrink-0">{i + 1}</span>
                <select className="text-sm border border-slate-200 rounded-md px-2 py-1.5 bg-white flex-1 min-w-0" value={step.serviceId} onChange={(e) => updateStep(step.id, { serviceId: e.target.value })}>
                  {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <input className="text-sm border border-slate-200 rounded-md px-2 py-1.5 bg-white w-32 shrink-0" placeholder="Label (optional)" value={step.label} onChange={(e) => updateStep(step.id, { label: e.target.value })} />
                <button type="button" onClick={() => moveStep(i, -1)} disabled={i === 0} className="text-slate-400 hover:text-slate-700 disabled:opacity-30 shrink-0"><ChevronUp size={14} /></button>
                <button type="button" onClick={() => moveStep(i, 1)} disabled={i === form.steps.length - 1} className="text-slate-400 hover:text-slate-700 disabled:opacity-30 shrink-0"><ChevronDown size={14} /></button>
                <button type="button" onClick={() => removeStep(step.id)} className="text-slate-400 hover:text-red-600 shrink-0"><X size={14} /></button>
              </div>
            ))}
          </div>
        )}
      </div>

      <button disabled={!form.name.trim() || form.steps.length === 0} onClick={() => onSave(form)} className="w-full bg-slate-900 text-white text-sm font-medium py-2.5 rounded-lg disabled:opacity-40 mt-3">Save course</button>
    </Modal>
  );
}

/* ---------------- invoices (scoped to a gig job) ---------------- */

function buildInvoiceEmail(invoice, client, job) {
  const lines = invoice.items.map((i) => `- ${i.description}: ${fmtMoney(i.price * i.qty)}`);
  const subject = `Invoice from ${job?.name || "your session provider"} — ${fmtDate(invoice.date)}`;
  const body = [
    `Hi ${client?.name || "there"},`,
    "",
    `Here's your invoice for ${fmtDate(invoice.date)}:`,
    "",
    ...lines,
    "",
    `Total: ${fmtMoney(invoice.total)}`,
    "",
    "Thanks!",
  ].join("\n");
  return { subject, body };
}
function mailtoLink(email, subject, body) {
  return `mailto:${email || ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function deriveGroupRecordId(bookings) {
  const ids = new Set(bookings.map((b) => b.groupRecordId).filter(Boolean));
  return ids.size === 1 ? [...ids][0] : null;
}

function InvoicesTab({ data, persist, gigJobs, gigJobId, setGigJobId }) {
  const [showForm, setShowForm] = useState(false);
  if (gigJobs.length === 0) return <EmptyState text="Invoices belong to a 'Gig / Clients' job. Add one from the Jobs tab first." />;

  const job = gigJobs.find((j) => j.id === gigJobId);
  const clientById = (id) => data.clients.find((c) => c.id === id);
  const serviceById = (id) => data.services.find((s) => s.id === id);

  const uninvoiced = data.bookings.filter((b) => b.jobId === gigJobId && b.status === "completed" && !b.invoiced);
  const byClient = useMemo(() => {
    const map = {};
    uninvoiced.forEach((b) => { map[b.clientId] = map[b.clientId] || []; map[b.clientId].push(b); });
    return map;
  }, [uninvoiced]);

  const quickGenerate = (clientId) => {
    const bookings = byClient[clientId];
    const items = bookings.flatMap((b) => [
      { description: serviceById(b.serviceId)?.name || "Service", qty: 1, price: Number(b.price || 0) },
      ...(b.addOns || []).map((a) => ({ description: a.name, qty: 1, price: Number(a.price || 0) })),
      ...(b.depositPaid && Number(b.depositRequired) > 0 ? [{ description: "Deposit already paid", qty: 1, price: -Number(b.depositRequired) }] : []),
    ]);
    const total = items.reduce((s, i) => s + i.price * i.qty, 0);
    const invoice = { id: uid(), jobId: gigJobId, clientId, date: todayStr(), items, total, status: "unpaid", bookingIds: bookings.map((b) => b.id), groupRecordId: deriveGroupRecordId(bookings), sentAt: null };
    const bookingsUpdated = data.bookings.map((b) => (bookings.some((x) => x.id === b.id) ? { ...b, invoiced: true } : b));
    persist({ ...data, invoices: [...data.invoices, invoice], bookings: bookingsUpdated });
  };

  const saveInvoice = (invoice, bookingIds) => {
    const bookingsUpdated = data.bookings.map((b) => (bookingIds.includes(b.id) ? { ...b, invoiced: true } : b));
    persist({ ...data, invoices: [...data.invoices, invoice], bookings: bookingsUpdated });
    setShowForm(false);
  };

  const toggleStatus = (id) => persist({ ...data, invoices: data.invoices.map((i) => (i.id === id ? { ...i, status: i.status === "paid" ? "unpaid" : "paid" } : i)) });
  const markSent = (id) => persist({ ...data, invoices: data.invoices.map((i) => (i.id === id ? { ...i, sentAt: new Date().toISOString() } : i)) });

  const invoicesForJob = data.invoices.filter((i) => i.jobId === gigJobId).sort((a, b) => b.date.localeCompare(a.date));

  const today = todayStr();
  const depositsDue = data.bookings.filter((b) => b.jobId === gigJobId && b.date >= today && b.status === "scheduled" && Number(b.depositRequired) > 0 && !b.depositPaid).sort((a, b) => a.date.localeCompare(b.date));
  const toggleDepositCollected = (bookingId) => persist({ ...data, bookings: data.bookings.map((b) => (b.id === bookingId ? { ...b, depositPaid: true } : b)) });

  return (
    <div>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <GigJobSelector gigJobs={gigJobs} gigJobId={gigJobId} setGigJobId={setGigJobId} />
        <button onClick={() => setShowForm(true)} className="flex items-center gap-1.5 bg-slate-900 text-white text-sm font-medium px-3.5 py-2 rounded-lg hover:bg-slate-800"><Plus size={15} /> New invoice</button>
      </div>

      {depositsDue.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <h3 className="text-sm font-semibold text-slate-700 mb-3">Deposits due ({depositsDue.length})</h3>
          <div className="space-y-2">
            {depositsDue.map((b) => (
              <div key={b.id} className="flex items-center justify-between text-sm">
                <span>{clientById(b.clientId)?.name || "Unknown"} — {serviceById(b.serviceId)?.name || "Service"} · {fmtDate(b.date)}</span>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-amber-700">{fmtMoney(b.depositRequired)}</span>
                  <button onClick={() => toggleDepositCollected(b.id)} className="text-xs font-medium bg-emerald-600 text-white px-3 py-1.5 rounded-lg hover:bg-emerald-700">Mark collected</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {Object.keys(byClient).length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <h3 className="text-sm font-semibold text-slate-700 mb-1">Ready to invoice</h3>
          <p className="text-xs text-slate-400 mb-3">Quick one-tap invoice for completed, uninvoiced sessions (no-shows excluded). For weekly/monthly billing or including no-shows, use "New invoice" instead.</p>
          <div className="space-y-2">
            {Object.entries(byClient).map(([clientId, bookings]) => {
              const c = clientById(clientId);
              const total = bookings.reduce((s, b) => s + netDue(b), 0);
              return (
                <div key={clientId} className="flex items-center justify-between text-sm">
                  <span>{c ? c.name : "Unknown"} — {bookings.length} completed · {fmtMoney(total)}</span>
                  <button onClick={() => quickGenerate(clientId)} className="text-xs font-medium bg-slate-900 text-white px-3 py-1.5 rounded-lg flex items-center gap-1">Generate invoice <ChevronRight size={12} /></button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <h3 className="text-sm font-semibold text-slate-700 mb-3">All invoices</h3>
      {invoicesForJob.length === 0 ? <EmptyState text="No invoices yet." /> : (
        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
          {invoicesForJob.map((inv) => {
            const c = clientById(inv.clientId);
            const { subject, body } = buildInvoiceEmail(inv, c, job);
            return (
              <div key={inv.id} className="flex items-center gap-3 px-4 py-3 flex-wrap">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium flex items-center gap-2">{c ? c.name : "Unknown"} {inv.groupRecordId && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-fuchsia-50 text-fuchsia-700 flex items-center gap-1"><Users2 size={10} /> {(data.groups || []).find((g) => g.id === inv.groupRecordId)?.name || "Group"}</span>}</div>
                  <div className="text-xs text-slate-500">{fmtDate(inv.date)} · {inv.items.length} item{inv.items.length > 1 ? "s" : ""}{inv.sentAt && <span className="text-emerald-600"> · sent {fmtDate(inv.sentAt.slice(0, 10))}</span>}</div>
                </div>
                <div className="text-sm font-semibold">{fmtMoney(inv.total)}</div>
                <a
                  href={mailtoLink(c?.email, subject, body)}
                  onClick={() => markSent(inv.id)}
                  className="text-xs font-medium border border-slate-200 rounded-lg px-2.5 py-1.5 hover:bg-slate-50 flex items-center gap-1"
                  title={c?.email ? `Email ${c.email}` : "No email on file for this client"}
                >
                  <Mail size={12} /> {inv.sentAt ? "Resend" : "Send"}
                </a>
                {c?.guardianEmail && (
                  <a
                    href={mailtoLink(c.guardianEmail, subject, body)}
                    onClick={() => markSent(inv.id)}
                    className="text-xs font-medium border border-slate-200 rounded-lg px-2.5 py-1.5 hover:bg-slate-50 flex items-center gap-1"
                    title={`Email guardian ${c.guardianEmail}`}
                  >
                    <Mail size={12} /> To guardian
                  </a>
                )}
                <button onClick={() => toggleStatus(inv.id)} className={`text-xs font-medium px-2.5 py-1 rounded-full flex items-center gap-1 ${inv.status === "paid" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{inv.status === "paid" && <Check size={11} />} {inv.status}</button>
              </div>
            );
          })}
        </div>
      )}

      {showForm && <InvoiceForm data={data} jobId={gigJobId} onSave={saveInvoice} onClose={() => setShowForm(false)} />}
    </div>
  );
}

function InvoiceForm({ data, jobId, onSave, onClose }) {
  const clients = data.clients.filter((c) => c.jobId === jobId);
  const [clientId, setClientId] = useState(clients[0]?.id || "");
  const [period, setPeriod] = useState("month"); // 'week' | 'month' | 'all' | 'custom'
  const [customStart, setCustomStart] = useState(addDays(todayStr(), -30));
  const [customEnd, setCustomEnd] = useState(todayStr());
  const [includeNoShows, setIncludeNoShows] = useState(false);
  const [excludedIds, setExcludedIds] = useState(new Set());

  const today = todayStr();
  const range = useMemo(() => {
    if (period === "week") return [startOfWeek(today), addDays(startOfWeek(today), 6)];
    if (period === "month") return [`${today.slice(0, 7)}-01`, addDays(addMonths(`${today.slice(0, 7)}-01`, 1), -1)];
    if (period === "custom") return [customStart, customEnd];
    return [null, null]; // 'all'
  }, [period, customStart, customEnd, today]);

  const candidates = useMemo(() => {
    return data.bookings.filter((b) => {
      if (b.jobId !== jobId || b.clientId !== clientId || b.invoiced) return false;
      if (b.status !== "completed" && !(includeNoShows && b.status === "no-show")) return false;
      if (range[0] && (b.date < range[0] || b.date > range[1])) return false;
      return true;
    }).sort((a, b) => a.date.localeCompare(b.date));
  }, [data.bookings, jobId, clientId, includeNoShows, range]);

  const selected = candidates.filter((b) => !excludedIds.has(b.id));
  const total = selected.reduce((s, b) => s + netDue(b), 0);

  const toggleExclude = (id) => setExcludedIds((cur) => { const next = new Set(cur); next.has(id) ? next.delete(id) : next.add(id); return next; });

  const handleSave = () => {
    const items = selected.flatMap((b) => [
      {
        description: `${data.services.find((s) => s.id === b.serviceId)?.name || "Service"}${b.status === "no-show" ? " (no-show)" : ""} — ${fmtDate(b.date)}`,
        qty: 1, price: Number(b.price || 0),
      },
      ...(b.addOns || []).map((a) => ({ description: `${a.name} — ${fmtDate(b.date)}`, qty: 1, price: Number(a.price || 0) })),
      ...(b.depositPaid && Number(b.depositRequired) > 0 ? [{ description: `Deposit already paid — ${fmtDate(b.date)}`, qty: 1, price: -Number(b.depositRequired) }] : []),
    ]);
    const invoice = { id: uid(), jobId, clientId, date: todayStr(), items, total, status: "unpaid", bookingIds: selected.map((b) => b.id), groupRecordId: deriveGroupRecordId(selected), sentAt: null };
    onSave(invoice, selected.map((b) => b.id));
  };

  return (
    <Modal title="New invoice" onClose={onClose} wide>
      <Field label="Client">
        <select className={inputCls} value={clientId} onChange={(e) => setClientId(e.target.value)}>
          {clients.length === 0 && <option value="">Add a client first</option>}
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>
      <Field label="Billing period">
        <div className="flex gap-1.5 flex-wrap">
          {[["week", "This week"], ["month", "This month"], ["all", "All uninvoiced"], ["custom", "Custom range"]].map(([k, label]) => (
            <button type="button" key={k} onClick={() => setPeriod(k)} className={`text-xs font-medium px-2.5 py-1.5 rounded-full border ${period === k ? "bg-slate-900 text-white border-transparent" : "border-slate-200 text-slate-500"}`}>{label}</button>
          ))}
        </div>
      </Field>
      {period === "custom" && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="From"><input type="date" className={inputCls} value={customStart} onChange={(e) => setCustomStart(e.target.value)} /></Field>
          <Field label="To"><input type="date" className={inputCls} value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} /></Field>
        </div>
      )}
      <label className="flex items-center gap-2 text-sm text-slate-700 mb-3 cursor-pointer">
        <input type="checkbox" checked={includeNoShows} onChange={(e) => setIncludeNoShows(e.target.checked)} /> Include no-shows (charged at session price)
      </label>

      <div className="border-t border-slate-100 pt-3">
        <span className="block text-xs font-medium text-slate-500 mb-2">Line items ({selected.length} of {candidates.length} included)</span>
        {candidates.length === 0 ? (
          <p className="text-sm text-slate-400 mb-3">No uninvoiced sessions match this period.</p>
        ) : (
          <div className="space-y-1.5 max-h-48 overflow-y-auto mb-3">
            {candidates.map((b) => {
              const included = !excludedIds.has(b.id);
              return (
                <label key={b.id} className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={included} onChange={() => toggleExclude(b.id)} />
                  <span className={included ? "text-slate-700" : "text-slate-300 line-through"}>{fmtDate(b.date)} — {data.services.find((s) => s.id === b.serviceId)?.name || "Service"}{b.status === "no-show" ? " (no-show)" : ""}</span>
                  <span className={`ml-auto ${included ? "text-slate-500" : "text-slate-300"}`}>{fmtMoney(netDue(b))}{b.addOns?.length ? ` (+${b.addOns.length} add-on${b.addOns.length > 1 ? "s" : ""})` : ""}{b.depositPaid && Number(b.depositRequired) > 0 ? ` (dep. paid)` : ""}</span>
                </label>
              );
            })}
          </div>
        )}
        <div className="flex items-center justify-between text-sm font-semibold border-t border-slate-100 pt-2 mb-3">
          <span>Total</span><span>{fmtMoney(total)}</span>
        </div>
      </div>

      <button disabled={selected.length === 0} onClick={handleSave} className="w-full bg-slate-900 text-white text-sm font-medium py-2.5 rounded-lg disabled:opacity-40">Create invoice</button>
    </Modal>
  );
}

/* ---------------- expenses ---------------- */

const EXPENSE_CATEGORIES = ["Travel/Mileage", "Equipment", "Uniform/Attire", "Supplies", "Licensing/Certification", "Meals", "Software/Subscriptions", "Other"];

function ExpensesTab({ data, persist }) {
  const [editing, setEditing] = useState(null);
  const today = todayStr();
  const thisMonth = today.slice(0, 7);

  const jobById = (id) => data.jobs.find((j) => j.id === id);
  const clientById = (id) => data.clients.find((c) => c.id === id);
  const groupById = (id) => (data.groups || []).find((g) => g.id === id);
  const sorted = [...data.expenses].sort((a, b) => b.date.localeCompare(a.date));
  const totalThisMonth = data.expenses.filter((e) => e.date.startsWith(thisMonth)).reduce((s, e) => s + Number(e.amount), 0);

  const save = (expense) => {
    const exists = data.expenses.some((e) => e.id === expense.id);
    persist({ ...data, expenses: exists ? data.expenses.map((e) => (e.id === expense.id ? expense : e)) : [...data.expenses, expense] });
    setEditing(null);
  };
  const remove = (id) => persist({ ...data, expenses: data.expenses.filter((e) => e.id !== id) });

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <StatCard label="Expenses this month" value={fmtMoney(totalThisMonth)} icon={Wallet} />
        <button onClick={() => setEditing("new")} className="flex items-center gap-1.5 bg-slate-900 text-white text-sm font-medium px-3.5 py-2 rounded-lg hover:bg-slate-800"><Plus size={15} /> Add expense</button>
      </div>

      {sorted.length === 0 ? <EmptyState text="No expenses logged yet." cta="Add an expense" onClick={() => setEditing("new")} /> : (
        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 mt-4">
          {sorted.map((e) => (
            <div key={e.id} className="flex items-center gap-3 px-4 py-3">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium flex items-center gap-2">{e.description} {e.recurring && <Repeat size={11} className="text-slate-400" />}</div>
                <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5 flex-wrap">
                  <span className="flex items-center gap-1"><Tag size={10} /> {e.category}</span>
                  <JobBadge job={jobById(e.jobId)} />
                  {e.clientId && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-sky-50 text-sky-700">{clientById(e.clientId)?.name || "Client"}</span>}
                  {e.groupRecordId && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-fuchsia-50 text-fuchsia-700 flex items-center gap-1"><Users2 size={10} /> {groupById(e.groupRecordId)?.name || "Group"}</span>}
                  <span>{fmtDate(e.date)}</span>
                </div>
              </div>
              <div className="text-sm font-semibold">{fmtMoney(e.amount)}</div>
              <button onClick={() => setEditing(e)} className="text-slate-400 hover:text-slate-700 p-1"><Pencil size={14} /></button>
              <button onClick={() => remove(e.id)} className="text-slate-400 hover:text-red-600 p-1"><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      )}
      {editing && <ExpenseForm expense={editing === "new" ? null : editing} data={data} onSave={save} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ExpenseForm({ expense, data, onSave, onClose }) {
  const [form, setForm] = useState(expense || { id: uid(), jobId: null, clientId: null, groupRecordId: null, date: todayStr(), description: "", category: EXPENSE_CATEGORIES[0], amount: 0, recurring: false, frequency: "monthly" });

  const clientsForJob = form.jobId ? data.clients.filter((c) => c.jobId === form.jobId) : [];
  const groupsForJob = form.jobId ? (data.groups || []).filter((g) => g.jobId === form.jobId) : [];

  return (
    <Modal title={expense ? "Edit expense" : "Add expense"} onClose={onClose}>
      <Field label="Description"><input className={inputCls} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount"><input type="number" className={inputCls} value={form.amount} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} /></Field>
        <Field label="Date"><input type="date" className={inputCls} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
      </div>
      <Field label="Category">
        <select className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
          {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </Field>
      <Field label="Job">
        <select className={inputCls} value={form.jobId || ""} onChange={(e) => setForm({ ...form, jobId: e.target.value || null, clientId: null, groupRecordId: null })}>
          <option value="">General (not job-specific)</option>
          {data.jobs.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
        </select>
      </Field>
      {(clientsForJob.length > 0 || groupsForJob.length > 0) && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Link to client (optional)">
            <select className={inputCls} value={form.clientId || ""} onChange={(e) => setForm({ ...form, clientId: e.target.value || null, groupRecordId: e.target.value ? null : form.groupRecordId })}>
              <option value="">None</option>
              {clientsForJob.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Link to group (optional)">
            <select className={inputCls} value={form.groupRecordId || ""} onChange={(e) => setForm({ ...form, groupRecordId: e.target.value || null, clientId: e.target.value ? null : form.clientId })}>
              <option value="">None</option>
              {groupsForJob.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </Field>
        </div>
      )}
      <label className="flex items-center gap-2 text-sm text-slate-700 mb-2 cursor-pointer">
        <input type="checkbox" checked={form.recurring} onChange={(e) => setForm({ ...form, recurring: e.target.checked })} /> This is a recurring expense
      </label>
      {form.recurring && (
        <Field label="Frequency">
          <select className={inputCls} value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value })}>
            <option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option>
          </select>
        </Field>
      )}
      <button disabled={!form.description.trim()} onClick={() => onSave(form)} className="w-full bg-slate-900 text-white text-sm font-medium py-2.5 rounded-lg disabled:opacity-40 mt-1">Save expense</button>
    </Modal>
  );
}
