/**
 * ✏️ Home page content, one entry per language (missing ones fall back to the
 * default locale). Content (marketing copy, lists, data) lives in
 * src/content; short UI labels live in src/i18n. Replace freely per project.
 * Icons are lucide icon names, mapped in the component.
 */
export type FeatureIcon = "settings" | "server" | "shield" | "refresh" | "smartphone" | "sparkles";

export interface HomeContent {
  hero: {
    eyebrow: string;
    title: string;
    body: string;
    primaryCta: string;
    secondaryCta: string;
    secondaryHref: string;
  };
  features: readonly { icon: FeatureIcon; title: string; body: string }[];
}

export const homeContent: Record<string, HomeContent> = {
  en: {
    hero: {
      eyebrow: "Agency OS for social media",
      title: "Every client. Every platform. One [calm] calendar.",
      body: "Plan and schedule Facebook, Instagram and TikTok for every client from one panel — with direct publishing when you choose, and approval only when a client needs it.",
      primaryCta: "Open Postvera",
      secondaryCta: "How it works",
      secondaryHref: "https://github.com/mdraselswe/postvera",
    },
    features: [
      {
        icon: "settings",
        title: "All clients, one calendar",
        body: "See every client, platform and status together, then filter down to one workspace.",
      },
      {
        icon: "server",
        title: "Direct by default",
        body: "Publish without waiting for approval, or turn approval on per client.",
      },
      {
        icon: "shield",
        title: "Platforms tracked separately",
        body: "Facebook can succeed while Instagram retries — one failure never hides the rest.",
      },
      {
        icon: "refresh",
        title: "Bulk scheduling",
        body: "Prepare a week or a month of content with posting slots for each client.",
      },
      {
        icon: "smartphone",
        title: "Raw media inbox",
        body: "Clients upload photos and clips; your team turns them into final content.",
      },
      {
        icon: "sparkles",
        title: "Package clarity",
        body: "One master content counts once, even when it goes to three platforms.",
      },
    ],
  },
  bn: {
    hero: {
      eyebrow: "সোশ্যাল মিডিয়ার Agency OS",
      title: "সব ক্লায়েন্ট। সব প্ল্যাটফর্ম। এক [শান্ত] ক্যালেন্ডার।",
      body: "এক প্যানেল থেকে সব ক্লায়েন্টের Facebook, Instagram আর TikTok পরিকল্পনা ও শিডিউল করুন — চাইলে direct publish, দরকার হলে client approval।",
      primaryCta: "Postvera খুলুন",
      secondaryCta: "কীভাবে কাজ করে",
      secondaryHref: "https://github.com/mdraselswe/postvera",
    },
    features: [
      {
        icon: "settings",
        title: "সব ক্লায়েন্ট, এক ক্যালেন্ডার",
        body: "সব ক্লায়েন্ট, প্ল্যাটফর্ম আর status একসাথে দেখুন, তারপর একটি workspace-এ filter করুন।",
      },
      {
        icon: "server",
        title: "Direct-ই default",
        body: "অনুমোদনের অপেক্ষা না করে publish করুন, অথবা ক্লায়েন্ট অনুযায়ী approval চালু করুন।",
      },
      {
        icon: "shield",
        title: "প্রতিটি প্ল্যাটফর্ম আলাদা ট্র্যাক",
        body: "Facebook সফল হলেও Instagram retry হতে পারে — একটি ব্যর্থতা বাকিগুলো লুকাবে না।",
      },
      {
        icon: "refresh",
        title: "Bulk scheduling",
        body: "প্রতিটি ক্লায়েন্টের posting slot দিয়ে এক সপ্তাহ বা এক মাসের কনটেন্ট সাজান।",
      },
      {
        icon: "smartphone",
        title: "Raw মিডিয়া ইনবক্স",
        body: "ক্লায়েন্ট ছবি ও ক্লিপ upload করবে; আপনার টিম final কনটেন্ট বানাবে।",
      },
      {
        icon: "sparkles",
        title: "প্যাকেজের পরিষ্কার হিসাব",
        body: "একটি মাস্টার কনটেন্ট তিন প্ল্যাটফর্মে গেলেও package-এ একবারই count হবে।",
      },
    ],
  },
};
