import { createFileRoute } from "@tanstack/react-router";

import { ArxPage } from "../components/arx/ArxPage";

export const Route = createFileRoute("/_chat/arx")({
  component: ArxPage,
});
