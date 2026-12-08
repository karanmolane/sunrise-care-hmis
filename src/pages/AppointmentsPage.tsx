import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, PhoneCall, Stethoscope, UserX } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { Appointment, Patient, UserAccount } from '../types/hmis';

const SLOTS = [
  '09:00',
  '09:30',
  '10:00',
  '10:30',
  '11:00',
  '11:30',
  '12:00',
  '14:00',
  '14:30',
  '15:00',
  '15:30',
  '16:00',
];

function StatusBadge({ status }: { status: Appointment['status'] }) {
  if (status === 'IN_CONSULTATION') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-teal-300 bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-900">
        <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
        In consultation
      </span>
    );
  }
  if (status === 'WAITING') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-950">
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        Waiting
      </span>
    );
  }
  if (status === 'COMPLETED') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-900">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        Done
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
      <UserX className="h-3.5 w-3.5" aria-hidden="true" />
      No-show
    </span>
  );
}

export function AppointmentsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [filterDoctor, setFilterDoctor] = useState(user?.role === 'DOCTOR' ? user.id : '');
  const [doctors, setDoctors] = useState<UserAccount[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [appts, setAppts] = useState<Awaited<ReturnType<typeof api.listAppointments>>>([]);
  const [selectedPatient, setSelectedPatient] = useState(searchParams.get('patientId') ?? '');
  const [selectedDoctor, setSelectedDoctor] = useState('');
  const [slotTime, setSlotTime] = useState(SLOTS[0]);

  const load = async () => {
    const [d, p, a] = await Promise.all([
      api.listDoctors(),
      api.searchPatients(''),
      api.listAppointments(date),
    ]);
    setDoctors(d);
    setPatients(p);
    setAppts(filterDoctor ? a.filter((item) => item.doctorId === filterDoctor) : a);
    if (!selectedDoctor && d[0]) setSelectedDoctor(d[0].id);
    if (!selectedPatient && p[0]) setSelectedPatient(p[0].id);
  };

  useEffect(() => {
    load();
  }, [date, filterDoctor]);

  useEffect(() => {
    const pid = searchParams.get('patientId');
    if (pid) setSelectedPatient(pid);
  }, [searchParams]);

  const started = appts.filter((a) => a.consultantStartTime);
  const avgWait = started.length
    ? Math.round(
        started.reduce(
          (s, a) =>
            s +
            (new Date(a.consultantStartTime!).getTime() - new Date(a.arrivalTime).getTime()) /
              60000,
          0
        ) / started.length
      )
    : 0;

  const bookSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await api.bookAppointment({
        patientId: selectedPatient,
        doctorId: selectedDoctor,
        date,
        slotTime,
      });
      showToast({
        type: 'success',
        title: `Appointment booked · Token #${created.tokenNumber}`,
        message: `Scheduled for ${created.slotTime}.`,
      });
      load();
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Slot booking blocked',
        message: err instanceof Error ? err.message : 'Choose another available slot.',
      });
    }
  };

  const walkIn = async () => {
    try {
      const created = await api.generateWalkInToken(selectedPatient, selectedDoctor);
      showToast({
        type: 'success',
        title: `Walk-in Token #${created.tokenNumber} issued`,
        message: 'Added to today’s waiting queue.',
      });
      load();
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Unable to issue walk-in token',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  const callNext = async () => {
    const docId = filterDoctor || (user?.role === 'DOCTOR' ? user.id : selectedDoctor);
    if (!docId) return;
    try {
      const next = await api.callNextWaitingPatient(docId);
      if (!next) {
        showToast({
          type: 'info',
          title: 'Queue is clear',
          message: 'No waiting patients left for this consultant today.',
        });
      } else {
        showToast({
          type: 'success',
          title: `Now serving Token #${next.tokenNumber}`,
          message: 'Waiting timer stopped for this patient.',
        });
      }
      load();
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Could not call next patient',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  const markNoShow = async (apptId: string) => {
    try {
      await api.markAppointmentNoShow(apptId);
      showToast({
        type: 'info',
        title: 'Marked as no-show',
        message: 'Slot updated in today’s queue.',
      });
      load();
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Unable to mark no-show',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">OPD Appointments & Token Queue</h1>
          <p className="text-sm text-slate-600">
            Day view per doctor. Waiting time stops strictly when the consultant calls the patient.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2 text-right">
            <div className="text-xs font-medium text-teal-800">Avg Wait Time</div>
            <div className="font-mono text-lg font-bold tabular-nums text-teal-950">
              {avgWait} min
            </div>
          </div>

          <select
            aria-label="Filter queue by doctor"
            value={filterDoctor}
            onChange={(e) => setFilterDoctor(e.target.value)}
            className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">All Consultants</option>
            {doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.fullName} ({d.specialty?.replace('_', ' ')})
              </option>
            ))}
          </select>

          <input
            aria-label="Queue date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />

          {(user?.role === 'DOCTOR' || user?.role === 'FRONT_DESK' || user?.role === 'ADMIN') && (
            <button
              type="button"
              onClick={callNext}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900 whitespace-nowrap"
            >
              <PhoneCall className="h-4 w-4" aria-hidden="true" />
              Call Next
            </button>
          )}
        </div>
      </div>

      {(user?.role === 'FRONT_DESK' || user?.role === 'ADMIN') && (
        <form
          onSubmit={bookSlot}
          className="grid items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-12"
        >
          <div className="sm:col-span-4">
            <label htmlFor="appt-pat" className="block text-xs font-semibold text-slate-800">
              Patient
            </label>
            <select
              id="appt-pat"
              value={selectedPatient}
              onChange={(e) => setSelectedPatient(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.uhid} — {p.fullName}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-4">
            <label htmlFor="appt-doc" className="block text-xs font-semibold text-slate-800">
              Consultant
            </label>
            <select
              id="appt-doc"
              value={selectedDoctor}
              onChange={(e) => setSelectedDoctor(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
            >
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.fullName} ({d.specialty?.replace('_', ' ')})
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="appt-slot" className="block text-xs font-semibold text-slate-800">
              Time Slot
            </label>
            <select
              id="appt-slot"
              value={slotTime}
              onChange={(e) => setSlotTime(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2 font-mono text-sm"
            >
              {SLOTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <button
              type="submit"
              className="min-h-[44px] flex-1 rounded-lg bg-teal-800 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-900 whitespace-nowrap"
            >
              Book Slot
            </button>
            <button
              type="button"
              onClick={walkIn}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              Walk-In
            </button>
          </div>
        </form>
      )}

      {/* Desktop Table */}
      <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white md:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
            <tr>
              <th className="px-4 py-3 font-semibold">Token</th>
              <th className="px-4 py-3 font-semibold">Patient</th>
              <th className="px-4 py-3 font-semibold">Consultant</th>
              <th className="px-4 py-3 font-semibold">Type / Slot</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold">Wait Time</th>
              <th className="px-4 py-3 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {appts.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  No appointments or walk-in tokens for {date}.
                </td>
              </tr>
            ) : (
              appts.map((a) => {
                const waitMins = a.consultantStartTime
                  ? Math.max(
                      0,
                      Math.round(
                        (new Date(a.consultantStartTime).getTime() -
                          new Date(a.arrivalTime).getTime()) /
                          60000
                      )
                    )
                  : Math.max(
                      0,
                      Math.round((Date.now() - new Date(a.arrivalTime).getTime()) / 60000)
                    );
                return (
                  <tr key={a.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-base font-bold tabular-nums text-teal-900">
                      #{a.tokenNumber}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{a.patientName}</div>
                      <div className="font-mono text-xs text-slate-500">{a.patientUhid}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-800">{a.doctorName}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">
                      {a.isWalkIn ? 'Walk-In' : `Slot ${a.slotTime}`}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={a.status} />
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700">
                      {waitMins} min{' '}
                      <span className="font-sans text-slate-500">
                        {a.consultantStartTime ? '· stopped' : '· waiting'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {user?.role === 'DOCTOR' && (
                          <Link
                            to={`/opd/${a.patientId}?visitId=${a.id}`}
                            className="inline-flex min-h-[40px] items-center rounded-lg bg-teal-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-900 whitespace-nowrap"
                          >
                            Consult
                          </Link>
                        )}
                        {a.status === 'WAITING' &&
                          (user?.role === 'FRONT_DESK' ||
                            user?.role === 'ADMIN' ||
                            user?.role === 'DOCTOR') && (
                            <button
                              type="button"
                              onClick={() => markNoShow(a.id)}
                              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              No-show
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Responsive Mobile Cards */}
      <div className="space-y-3 md:hidden">
        {appts.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            No appointments or walk-in tokens for {date}.
          </div>
        ) : (
          appts.map((a) => (
            <div key={a.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-lg font-bold text-teal-900">#{a.tokenNumber}</span>
                <StatusBadge status={a.status} />
              </div>
              <div className="font-bold text-slate-900">{a.patientName}</div>
              <div className="text-xs text-slate-600">
                {a.patientUhid} · {a.doctorName} · {a.isWalkIn ? 'Walk-In' : `Slot ${a.slotTime}`}
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                {user?.role === 'DOCTOR' && (
                  <Link
                    to={`/opd/${a.patientId}?visitId=${a.id}`}
                    className="inline-flex min-h-[44px] items-center rounded-lg bg-teal-800 px-4 py-2 text-xs font-semibold text-white"
                  >
                    Open Workbench
                  </Link>
                )}
                {a.status === 'WAITING' &&
                  (user?.role === 'FRONT_DESK' ||
                    user?.role === 'ADMIN' ||
                    user?.role === 'DOCTOR') && (
                    <button
                      type="button"
                      onClick={() => markNoShow(a.id)}
                      className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
                    >
                      Mark No-show
                    </button>
                  )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
export default AppointmentsPage;
