"use client";

import { Card, EmptyState } from "@/components/ui";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="container-page py-10">
      <Card>
        <EmptyState title="This page didn't load">
          <p>Something went wrong on our side. Try again in a moment.</p>
          <button
            type="button"
            onClick={reset}
            className="mt-4 inline-flex h-9 items-center rounded-lg border border-line-strong bg-raised px-3.5 text-sm font-medium text-fg hover:bg-hover"
          >
            Try again
          </button>
        </EmptyState>
      </Card>
    </main>
  );
}
