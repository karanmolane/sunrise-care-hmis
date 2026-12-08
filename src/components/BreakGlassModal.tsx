import React, { useState } from 'react';
import { z } from 'zod';
import { ShieldAlert, X } from 'lucide-react';
import { api } from '../services/api';
import type { Patient } from '../types/hmis';

const schema = z.object({
  patientRef: z.string().min(4, 'Enter a valid patient UHID (e.g., SCH-2026-000030-X) or UUID'),
  reason: z.string().min(10, 'Provide a clear emergency justification (at least 10 characters)'),
});

export function BreakGlassModal({
  open,
  onClose,
  onGranted,
}: {
  open: boolean;
  onClose: () => void;
  onGranted: (patient: Patient) => void;
}) {
  const [patientRef, setPatientRef] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError('');
    const parsed = schema.safeParse({ patientRef, reason });
    if (!parsed.success) {
      const fieldErrs: Record<string, string> = {};
      parsed.error.issues.forEach((i) => {
        fieldErrs[String(i.path[0])] = i.message;
      });
      setErrors(fieldErrs);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      const p = await api.requestBreakGlassAccess(parsed.data.patientRef, parsed.data.reason);
      setPatientRef('');
      setReason('');
      onGranted(p);
      onClose();
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Unable to grant emergency access.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="break-glass-title"
    >
      <div className="w-full max-w-md rounded-xl border border-red-300 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 text-red-700">
            <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
            <h2 id="break-glass-title" className="text-base font-bold">
              Break-Glass Emergency Access
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2 text-sm text-slate-600">
          Grants immediate access to a patient outside your assignment. Your identity, patient UHID,
          timestamp, and reason are permanently recorded in the Admin Audit Log.
        </p>

        <form onSubmit={submit} className="mt-4 space-y-4">
          <div>
            <label htmlFor="bg-ref" className="block text-xs font-semibold text-slate-800">
              Patient UHID or Record UUID
            </label>
            <input
              id="bg-ref"
              value={patientRef}
              onChange={(e) => setPatientRef(e.target.value)}
              placeholder="e.g., SCH-2026-000030-..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
            {errors.patientRef && (
              <p className="mt-1 text-xs font-medium text-red-700">{errors.patientRef}</p>
            )}
          </div>

          <div>
            <label htmlFor="bg-reason" className="block text-xs font-semibold text-slate-800">
              Mandatory Clinical or Emergency Reason
            </label>
            <textarea
              id="bg-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Emergency casualty cover; primary consultant unavailable in OT"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {errors.reason && (
              <p className="mt-1 text-xs font-medium text-red-700">{errors.reason}</p>
            )}
          </div>

          {serverError && (
            <p className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs font-medium text-red-800">
              {serverError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-60"
            >
              {submitting ? 'Authorizing...' : 'Confirm Break-Glass Access'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
