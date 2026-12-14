"use client"
// @jsxRuntime classic
// @jsx jsx

import { SignUp } from "@clerk/nextjs";
import { Suspense } from "react";
import { useEffect, useState } from "react";

export default function SignUpPage() {
  const [isClerkConfigured, setIsClerkConfigured] = useState(false);
  
  useEffect(() => {
    setIsClerkConfigured(!!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
  }, []);

  if (!isClerkConfigured) {
    return <p>Sign up via Clerk is not configured. Please set NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY.</p>;
  }

  return (
    <div
      style={{
        display: "flex",
        minHeight: "100vh",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Suspense>
        <SignUp />
      </Suspense>
    </div>
  );
}
