import type { MetadataRoute } from "next";
import { robotsRules } from "@/lib/discovery/seo";
import { siteUrl } from "@/lib/site";

// Spec 0005 AC-15: public pages are crawlable; staff, checkout, booking, and API paths are not.
export default function robots(): MetadataRoute.Robots {
  return robotsRules(siteUrl());
}
