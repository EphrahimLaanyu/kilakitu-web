"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import Navbar from "../../components/Navbar";
import Footer from "../../components/Footer";
import { getStoredTokens } from "../../lib/authApi";
import {
  fetchLipaMdogoByPhone,
  submitLipaMdogoApplication,
} from "../../lib/priority3Api";

const UNDERLINE_INPUT =
  "w-full border-b border-neutral-300 focus:border-neutral-950 bg-transparent py-1.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none transition-colors";

const FIELD_LABEL =
  "block text-[11px] font-medium uppercase tracking-wider text-neutral-500 mb-0.5";

export default function LipaMdogoPage() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [phone, setPhone] = useState("");
  const [idNumber, setIdNumber] = useState("");
  const [occupation, setOccupation] = useState("");
  const [monthlyIncome, setMonthlyIncome] = useState("");
  const [idFrontFile, setIdFrontFile] = useState<File | null>(null);
  const [payslipFile, setPayslipFile] = useState<File | null>(null);

  const [checkingStatus, setCheckingStatus] = useState(false);
  const [statusData, setStatusData] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const session = getStoredTokens();
      setIsLoggedIn(Boolean(session.accessToken));
      if (typeof session.user?.phone === "string" && session.user.phone) {
        setPhone(session.user.phone);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  async function handleCheckStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!phone.trim()) return;
    setCheckingStatus(true);
    setBanner(null);
    try {
      const res = await fetchLipaMdogoByPhone(phone);
      setStatusData(res);
    } catch (err: unknown) {
      setBanner({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not fetch Lipa Mdogo status",
      });
    } finally {
      setCheckingStatus(false);
    }
  }

  async function handleApply(e: React.FormEvent) {
    e.preventDefault();
    if (!isLoggedIn) {
      setBanner({
        type: "err",
        text: "Please sign in first before submitting a Lipa Mdogo application.",
      });
      return;
    }
    setSubmitting(true);
    setBanner(null);
    try {
      const fd = new FormData();
      fd.append("phone", phone.trim());
      fd.append("idnumber", idNumber.trim());
      fd.append("nationalId", idNumber.trim());
      fd.append("occupation", occupation.trim());
      if (monthlyIncome) {
        fd.append("monthlyincome", monthlyIncome);
        fd.append("monthlyIncome", monthlyIncome);
      }
      if (idFrontFile) {
        fd.append("idFront", idFrontFile);
        fd.append("file", idFrontFile);
      }
      if (payslipFile) {
        fd.append("payslip", payslipFile);
      }

      const res = await submitLipaMdogoApplication(fd);
      setStatusData(res);
      setBanner({
        type: "ok",
        text: "Lipa Mdogo application submitted. Once approved (status = 2), instalment checkout unlocks automatically.",
      });
    } catch (err: unknown) {
      setBanner({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : "Failed to submit Lipa Mdogo application",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-white text-neutral-950 flex flex-col">
      <Navbar
        onAuthSessionChange={(session) => {
          setIsLoggedIn(Boolean(session.accessToken));
          if (typeof session.user?.phone === "string" && session.user.phone) {
            setPhone((prev) => prev || String(session.user?.phone));
          }
        }}
      />

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-8 pt-8 sm:pt-10 pb-20 space-y-8">
        {/* Editorial Page Header */}
        <div className="pb-6 border-b border-neutral-200 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C81E2B]">
              Flexible Financing
            </p>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-950">
              Lipa Mdogo Mdogo Instalments
            </h1>
            <p className="text-xs text-neutral-500">
              Check your existing approval status or submit your details to
              unlock structured monthly tech instalments.
            </p>
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 hover:border-neutral-950 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-900 transition-colors"
          >
            <span>← Back to Catalog</span>
          </Link>
        </div>

        {banner && (
          <div
            role={banner.type === "err" ? "alert" : "status"}
            className={`border-l-2 px-4 py-3 text-xs font-medium ${
              banner.type === "ok"
                ? "border-emerald-600 bg-emerald-50/70 text-emerald-900"
                : "border-[#C81E2B] bg-neutral-50 text-[#C81E2B]"
            }`}
          >
            {banner.text}
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-6">
          {/* Check Status Card */}
          <section className="rounded-xl bg-white border border-neutral-200 p-6 space-y-5">
            <div className="space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#D4A024]">
                Eligibility Lookup
              </p>
              <h2 className="text-base font-semibold tracking-tight text-neutral-950">
                Check Application Status
              </h2>
              <p className="text-xs text-neutral-500">
                Enter your registered phone number to inspect your Lipa Mdogo
                approval status.
              </p>
            </div>

            <form onSubmit={handleCheckStatus} className="space-y-4">
              <div>
                <label className={FIELD_LABEL}>Phone Number</label>
                <input
                  required
                  placeholder="0712345678"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={`${UNDERLINE_INPUT} tabular-nums`}
                />
              </div>
              <button
                type="submit"
                disabled={checkingStatus}
                className="w-full py-2.5 px-4 rounded-md bg-neutral-950 hover:bg-[#C81E2B] disabled:opacity-50 text-white text-xs font-semibold tracking-wide transition-colors cursor-pointer"
              >
                {checkingStatus ? "Checking..." : "Check Status"}
              </button>
            </form>

            {statusData !== null && (
              <div className="space-y-1.5 pt-2 border-t border-neutral-100">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
                  Server Record
                </p>
                <pre className="rounded-lg bg-neutral-50 border border-neutral-200 p-3.5 text-[11px] font-mono overflow-auto max-h-60 text-neutral-700">
                  {JSON.stringify(statusData, null, 2)}
                </pre>
              </div>
            )}
          </section>

          {/* Submit Application Card */}
          <section className="rounded-xl bg-white border border-neutral-200 p-6 space-y-5">
            <div className="space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C81E2B]">
                New Application
              </p>
              <h2 className="text-base font-semibold tracking-tight text-neutral-950">
                Apply for Lipa Mdogo Mdogo
              </h2>
              <p className="text-xs text-neutral-500">
                Submit your KYC details and optional supporting documents for
                quick verification.
              </p>
            </div>

            {!isLoggedIn && (
              <div className="rounded-lg bg-amber-50 border border-[#D4A024] px-3.5 py-2.5 text-xs text-neutral-900 font-medium">
                Sign in via the <span className="font-semibold">Account</span>{" "}
                menu in the navbar to submit an application.
              </div>
            )}

            <form onSubmit={handleApply} className="space-y-4">
              <div>
                <label className={FIELD_LABEL}>Phone Number</label>
                <input
                  required
                  placeholder="0712345678"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={`${UNDERLINE_INPUT} tabular-nums`}
                />
              </div>

              <div>
                <label className={FIELD_LABEL}>National ID Number</label>
                <input
                  required
                  placeholder="e.g. 32456789"
                  value={idNumber}
                  onChange={(e) => setIdNumber(e.target.value)}
                  className={`${UNDERLINE_INPUT} tabular-nums`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={FIELD_LABEL}>Occupation</label>
                  <input
                    required
                    placeholder="e.g. Software Engineer"
                    value={occupation}
                    onChange={(e) => setOccupation(e.target.value)}
                    className={UNDERLINE_INPUT}
                  />
                </div>
                <div>
                  <label className={FIELD_LABEL}>Monthly Income (KES)</label>
                  <input
                    type="number"
                    min="0"
                    placeholder="e.g. 85000"
                    value={monthlyIncome}
                    onChange={(e) => setMonthlyIncome(e.target.value)}
                    className={`${UNDERLINE_INPUT} tabular-nums`}
                  />
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                <label className={FIELD_LABEL}>
                  ID Document (optional file)
                </label>
                <input
                  type="file"
                  onChange={(e) => setIdFrontFile(e.target.files?.[0] || null)}
                  className="block w-full text-xs text-neutral-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-neutral-300 file:bg-white file:text-xs file:font-semibold file:text-neutral-900 hover:file:border-neutral-950 file:cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <label className={FIELD_LABEL}>
                  Payslip / Statement (optional file)
                </label>
                <input
                  type="file"
                  onChange={(e) => setPayslipFile(e.target.files?.[0] || null)}
                  className="block w-full text-xs text-neutral-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-neutral-300 file:bg-white file:text-xs file:font-semibold file:text-neutral-900 hover:file:border-neutral-950 file:cursor-pointer"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || !isLoggedIn}
                className="w-full py-2.5 px-4 rounded-md bg-[#C81E2B] hover:bg-[#A61621] disabled:opacity-40 text-white text-xs sm:text-sm font-semibold tracking-wide transition-colors cursor-pointer"
              >
                {submitting ? "Submitting..." : "Submit Application"}
              </button>
            </form>
          </section>
        </div>
      </main>

      <Footer />
    </div>
  );
}
