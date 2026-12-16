"use client";

import { createContext, useContext } from "react";
import { toast, ToastContainer, Slide } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";

type Severity = "success" | "error" | "info" | "warning";
interface SnackbarContextValue {
  showMessage: (message: string, severity?: Severity) => void;
}

const SnackbarContext = createContext<SnackbarContextValue | null>(null);

export const useSnackbar = () => {
  const ctx = useContext(SnackbarContext);
  if (!ctx) throw new Error("useSnackbar must be used within SnackbarProvider");
  return ctx;
};

// react-toastify's `toast()` is a plain module-level function, callable from anywhere
// (including the axios interceptor in lib/api.ts, which runs outside the React tree) - so,
// unlike the old MUI Snackbar version, this needs no module-level ref/useEffect dance to be
// reachable outside the provider's own component state.
const showMessage = (message: string, severity: Severity = "info") => {
  toast(message, { type: severity });
};

export const showGlobalMessage = (message: string, severity: Severity = "error") => {
  showMessage(message, severity);
};

export default function SnackbarProvider({ children }: { children: React.ReactNode }) {
  return (
    <SnackbarContext.Provider value={{ showMessage }}>
      {children}
      <ToastContainer
        position="bottom-center"
        autoClose={5000}
        hideProgressBar={false}
        newestOnTop
        closeOnClick
        pauseOnHover
        draggable={false}
        theme="colored"
        transition={Slide}
      />
    </SnackbarContext.Provider>
  );
}
