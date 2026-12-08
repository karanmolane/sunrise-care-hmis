import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Search, User, X } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { maskMobile } from '../utils/security';
import type { Patient } from '../types/hmis';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
}

export function GlobalSearchModal({ open, onClose }: GlobalSearchModalProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTimeout(() => inputRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !user) return;
    let active = true;
    const handle = window.setTimeout(async () => {
      setLoading(true);
      try {
        const list = await api.searchPatients(query);
        if (active) setResults(list.slice(0, 12));
      } catch {
        if (active) setResults([]);
      } finally {
        if (active) setLoading(false);
      }
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(handle);
    };
  }, [query, open, user]);

  if (!open || !user) return null;

  const openPatient = (patient: Patient) => {
    onClose();
    setQuery('');
    if (user.role === 'DOCTOR') {
      navigate(`/opd/${patient.id}`);
    } else if (user.role === 'NURSE') {
      navigate(`/vitals?patientId=${patient.id}`);
    } else if (user.role === 'BILLING') {
      navigate(`/billing?patientId=${patient.id}`);
    } else if (user.role === 'PHARMACIST') {
      navigate(`/pharmacy?patientId=${patient.id}`);
    } else if (user.role === 'FRONT_DESK') {
      navigate(`/appointments?patientId=${patient.id}`);
    } else {
      navigate(`/registration?patientId=${patient.id}`);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Search patients"
      className="no-print fixed inset-0 z-[65] flex items-start justify-center bg-slate-950/60 p-4 pt-16"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
          <Search className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search patients by name, UHID (SCH-...), or mobile number..."
            className="min-h-[44px] w-full bg-transparent text-base text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-600">
          Showing patients visible to your role (<strong>{user.role.replace('_', ' ')}</strong>).
          {(user.role === 'DOCTOR' || user.role === 'NURSE') &&
            ' Unassigned patients require Break-Glass emergency access.'}
        </div>

        <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
          {loading ? (
            <div className="p-6 text-center text-sm text-slate-500">Searching patient index...</div>
          ) : results.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              No patients matched &ldquo;{query}&rdquo; within your assigned scope.
            </div>
          ) : (
            results.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => openPatient(p)}
                className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-teal-50"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-100 text-teal-900">
                    <User className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-slate-900">{p.fullName}</div>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-slate-600">
                      <span>{p.uhid}</span>
                      <span>·</span>
                      <span>{p.gender}</span>
                      <span>·</span>
                      <span>DOB {p.dob}</span>
                      <span>·</span>
                      <span>{maskMobile(p.mobile)}</span>
                    </div>
                  </div>
                </div>
                {p.allergies.length > 0 && user.role !== 'FRONT_DESK' && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-red-300 bg-red-50 px-2 py-1 text-xs font-semibold text-red-800">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    Allergy
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
