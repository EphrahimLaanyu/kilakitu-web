import type { Metadata } from "next";
import ResetPasswordClient from "../../components/ResetPasswordClient";

export const metadata: Metadata = {
  title: "Reset Password | KilaKitu",
  description: "Set a new password for your KilaKitu account securely.",
  robots: {
    index: false,
    follow: false,
  },
  referrer: "no-referrer",
};

export default function ResetPasswordPage() {
  return <ResetPasswordClient />;
}
