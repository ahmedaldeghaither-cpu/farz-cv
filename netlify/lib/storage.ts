import { getStore } from "@netlify/blobs";

export const cvStore = () => getStore({ name: "cvs", consistency: "strong" });
