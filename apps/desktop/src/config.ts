import { PRODUCT_NAME as DEFAULT_PRODUCT_NAME } from "@aether-os/contracts";

export const PRODUCT_NAME =
  import.meta.env.VITE_PRODUCT_NAME?.trim() || DEFAULT_PRODUCT_NAME;

export const DEMO_GOAL =
  "Design a launch plan for a privacy-first personal knowledge application, produce the product brief and implementation outline, prepare a dynamic project workspace, and request approval before any external publication.";
