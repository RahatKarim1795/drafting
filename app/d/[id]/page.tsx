import { Suspense } from "react";
import { LoadState } from "@/components/board";
import BoardView from "./board-view";

export default function Page() {
  return (
    <Suspense fallback={<LoadState error={null} />}>
      <BoardView />
    </Suspense>
  );
}
