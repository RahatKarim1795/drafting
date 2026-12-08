import { Suspense } from "react";
import { LoadState } from "@/components/board";
import CaptainView from "./captain-view";

export default function Page() {
  return (
    <Suspense fallback={<LoadState error={null} />}>
      <CaptainView />
    </Suspense>
  );
}
