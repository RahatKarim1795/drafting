import { Suspense } from "react";
import { LoadState } from "@/components/board";
import AdminView from "./admin-view";

export default function Page() {
  return (
    <Suspense fallback={<LoadState error={null} />}>
      <AdminView />
    </Suspense>
  );
}
