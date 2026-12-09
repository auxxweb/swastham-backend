/**
 * Every CMS resource the admin can manage, described in plain language.
 *
 * kind: "collection" (many documents, ordered) or "singleton" (one document).
 * permission: which role permission is needed to edit it (see constants/roles.js).
 * publicPath(data): the website address a document appears at (preview & sitemap).
 */
import { f, seoFields } from "./fields.js";

const visibleToggle = (label = "Show this section on the homepage") => f.toggle(label, { default: true });

export const PROJECT_CATEGORIES = ["Residential", "Commercial", "Villa", "Apartment", "Modular Kitchen", "Bedroom", "Living Room", "Office", "Other"];
export const PROPERTY_TYPES = ["Apartment", "Villa / Independent house", "Office", "Showroom / Retail", "Other"];
export const SERVICE_GROUPS = ["Homes", "Workplaces", "End to end"];
export const MANUFACTURING_DIAGRAMS = [
  { value: "pressing", label: "Pressing (drawing)" },
  { value: "cnc", label: "CNC cutting (drawing)" },
  { value: "edge", label: "Edge banding (drawing)" },
  { value: "boring", label: "Boring (drawing)" },
  { value: "none", label: "No drawing" },
];
export const SYSTEM_PAGES = ["about", "services", "projects", "manufacturing", "gallery", "blogs", "faq", "contact", "careers", "testimonials", "privacy", "terms"];
export const HOMEPAGE_SECTIONS = [
  { value: "hero", label: "Main banner" },
  { value: "about", label: "About Swastam" },
  { value: "services", label: "Services" },
  { value: "projects", label: "Projects" },
  { value: "manufacturing", label: "Manufacturing" },
  { value: "process", label: "How we work" },
  { value: "why", label: "Why Swastam" },
  { value: "testimonials", label: "Testimonials" },
  { value: "gallery", label: "Gallery" },
  { value: "faq", label: "Questions & answers" },
  { value: "cta", label: "Closing call to action" },
];

const button = (label) => f.group(label, { label: f.text("Button text", { max: 40 }), link: f.link("Opens") }, { inline: true });

export const resources = {
  // ── Singletons ──────────────────────────────────────────────────────────────
  homepage: {
    kind: "singleton",
    label: "Homepage",
    singular: "Homepage",
    permission: "content",
    description: "Everything visitors see on the first page of your website, section by section.",
    publicPath: () => "/",
    fields: {
      sectionOrder: f.multiselect("Section order", HOMEPAGE_SECTIONS, { orderable: true, help: "Drag to change the order sections appear in." }),
      hero: f.group("Main banner", {
        visible: visibleToggle(),
        heading: f.text("Main homepage heading", { required: true, max: 80, help: "What visitors see when they open your website." }),
        italicWords: f.text("Words shown in italics (advanced)", { max: 20, help: "Word positions, for example 4,5 to italicise the 4th and 5th words." }),
        description: f.textarea("Text under the heading", { max: 240, rows: 2 }),
        image: f.image("Homepage main image", { required: true, help: "A wide, bright photo of finished work. At least 1920 pixels wide." }),
        video: f.url("Background video (optional)", { video: true, help: "A short, silent MP4 from the media library. The image shows while it loads." }),
        primary: button("First button"),
        secondary: button("Second button"),
        align: f.select("Text position", [{ value: "left", label: "Left" }, { value: "center", label: "Centre" }]),
      }),
      about: f.group("About Swastam", {
        visible: visibleToggle(),
        eyebrow: f.text("Small heading", { max: 60 }),
        heading: f.text("Heading", { max: 120 }),
        description: f.textarea("Main text", { max: 800 }),
        supporting: f.textarea("Supporting text", { max: 800 }),
        highlights: f.list("Highlights", { text: f.text("Highlight", { required: true, max: 120 }) }, { titleKey: "text", itemLabel: "highlight", max: 8 }),
        badge: f.group("Badge on the image", { value: f.text("Big text", { max: 10, help: "For example: 10+" }), label: f.text("Small text", { max: 40 }) }, { inline: true }),
        images: f.images("Images (up to 3)", { max: 3 }),
        button: button("Button"),
      }),
      services: f.group("Services", {
        visible: visibleToggle(),
        eyebrow: f.text("Small heading", { max: 60 }),
        heading: f.text("Heading", { max: 120 }),
        description: f.textarea("Description", { max: 400, rows: 2 }),
        groups: f.list(
          "Service groups shown",
          {
            eyebrow: f.text("Small heading", { max: 40 }),
            title: f.text("Title", { required: true, max: 80 }),
            intro: f.textarea("Description", { max: 300, rows: 2 }),
            image: f.image("Image"),
            items: f.tags("Bullet points", { max: 8 }),
            link: f.link("Opens"),
          },
          { titleKey: "title", itemLabel: "service group", max: 6 }
        ),
      }),
      projects: f.group("Projects", {
        visible: visibleToggle(),
        eyebrow: f.text("Small heading", { max: 60 }),
        heading: f.text("Heading", { max: 120 }),
        description: f.textarea("Description", { max: 400, rows: 2 }),
        selected: f.refs("Project collections to show", "project-collections", { help: "Leave empty to show all collections." }),
        count: f.number("How many to show", { min: 1, max: 12 }),
      }),
      manufacturing: f.group("Manufacturing", {
        visible: visibleToggle(),
        eyebrow: f.text("Small heading", { max: 80 }),
        heading: f.text("Heading", { max: 120 }),
        description: f.textarea("Description", { max: 500, rows: 2 }),
        supporting: f.textarea("Supporting text", { max: 500, rows: 2 }),
        note: f.text("Short line beside the steps", { max: 80 }),
        button: button("Button"),
      }),
      process: f.group("How we work", {
        visible: visibleToggle(),
        eyebrow: f.text("Small heading", { max: 60 }),
        heading: f.text("Heading", { max: 140 }),
        description: f.textarea("Description", { max: 300, rows: 2 }),
        steps: f.list("Steps", { title: f.text("Step", { required: true, max: 60 }), text: f.textarea("Description", { max: 200, rows: 2 }) }, { titleKey: "title", itemLabel: "step", max: 10 }),
      }),
      why: f.group("Why Swastam", {
        visible: visibleToggle(),
        eyebrow: f.text("Small heading", { max: 60 }),
        heading: f.text("Heading", { max: 140 }),
        image: f.image("Image"),
        benefits: f.list("Reasons", { title: f.text("Title", { required: true, max: 60 }), text: f.textarea("Description", { max: 240, rows: 2 }) }, { titleKey: "title", itemLabel: "reason", max: 9 }),
      }),
      testimonials: f.group("Testimonials", {
        visible: visibleToggle(),
        eyebrow: f.text("Small heading", { max: 60 }),
        heading: f.text("Heading", { max: 120 }),
        selected: f.refs("Testimonials to show", "testimonials", { help: "Leave empty to show all published testimonials." }),
      }),
      gallery: f.group("Gallery", {
        visible: visibleToggle(),
        eyebrow: f.text("Small heading", { max: 60 }),
        heading: f.text("Heading", { max: 120 }),
        description: f.textarea("Description", { max: 300, rows: 2 }),
        count: f.number("How many images", { min: 3, max: 24 }),
      }),
      faq: f.group("Questions & answers", {
        visible: visibleToggle(),
        eyebrow: f.text("Small heading", { max: 60 }),
        heading: f.text("Heading", { max: 120 }),
        description: f.textarea("Description", { max: 300, rows: 2 }),
        count: f.number("How many questions", { min: 1, max: 12 }),
      }),
      cta: f.group("Closing call to action", {
        visible: visibleToggle(),
        eyebrow: f.text("Small heading", { max: 60 }),
        heading: f.text("Heading", { max: 120 }),
        description: f.textarea("Text", { max: 300, rows: 2 }),
        image: f.image("Background image"),
        primary: button("First button"),
        secondary: button("Second button"),
      }),
    },
  },

  settings: {
    kind: "singleton",
    label: "Contact & website settings",
    singular: "Website settings",
    permission: "settings",
    description: "Your company details, phone numbers, address and social links — used across the whole website.",
    publicPath: () => "/contact/",
    fields: {
      company: f.group("Company", {
        name: f.text("Company name", { required: true, max: 80 }),
        legalName: f.text("Registered name", { max: 120 }),
        tagline: f.text("Tagline", { max: 80 }),
        shortIntro: f.textarea("Short introduction", { max: 400, rows: 3, help: "Used in the footer and when the website is shared." }),
        logoDark: f.image("Logo (for light backgrounds)"),
        logoLight: f.image("Logo (for dark backgrounds)"),
        vision: f.textarea("Vision", { max: 300, rows: 2 }),
        mission: f.textarea("Mission", { max: 300, rows: 2 }),
      }),
      contact: f.group("Contact details", {
        phones: f.list("Phone numbers", { display: f.text("Number as shown", { required: true, max: 30 }), tel: f.phone("Number to dial", { required: true, help: "With country code, for example +919895443222" }) }, { titleKey: "display", itemLabel: "phone number", max: 4 }),
        whatsapp: f.phone("WhatsApp number", { required: true, help: "Country code and number, digits only — for example 919895443222." }),
        whatsappMessage: f.text("Default WhatsApp message", { max: 160 }),
        email: f.email("Email address", { required: true }),
        hours: f.text("Business hours", { max: 120 }),
      }),
      address: f.group("Address", {
        line: f.text("Street / area", { required: true, max: 120 }),
        city: f.text("City", { max: 60 }),
        region: f.text("State", { max: 60 }),
        postalCode: f.text("PIN code", { max: 12 }),
        full: f.text("Address as shown on the website", { required: true, max: 200 }),
        mapsLink: f.url("Google Maps link"),
        mapsEmbed: f.url("Google Maps embed address (advanced)"),
      }),
      social: f.group("Social media", {
        instagram: f.url("Instagram"),
        instagramHandle: f.text("Instagram handle", { max: 40 }),
        facebook: f.url("Facebook"),
        youtube: f.url("YouTube"),
        linkedin: f.url("LinkedIn"),
      }),
      footer: f.group("Footer", {
        text: f.textarea("Footer text", { max: 400, rows: 3 }),
        tagline: f.text("Large closing line", { max: 80 }),
        copyright: f.text("Copyright text", { max: 120, help: "{year} is replaced with the current year." }),
        brochure: f.url("Brochure (PDF) link"),
      }),
      buttons: f.group("Default buttons", {
        headerCta: button("Header button"),
      }),
    },
  },

  navigation: {
    kind: "singleton",
    label: "Navigation menus",
    singular: "Navigation",
    permission: "content",
    description: "The menu at the top of every page and the links in the footer.",
    publicPath: () => "/",
    fields: {
      header: f.list(
        "Main menu",
        {
          label: f.text("Menu text", { required: true, max: 30 }),
          link: f.link("Opens", { required: true }),
          visible: f.toggle("Show", { default: true }),
          children: f.list("Dropdown items", { label: f.text("Text", { required: true, max: 40 }), link: f.link("Opens", { required: true }), visible: f.toggle("Show", { default: true }) }, { titleKey: "label", itemLabel: "dropdown item", max: 10 }),
        },
        { titleKey: "label", itemLabel: "menu item", max: 9 }
      ),
      secondary: f.list("More links (footer & mobile menu)", { label: f.text("Text", { required: true, max: 40 }), link: f.link("Opens", { required: true }), visible: f.toggle("Show", { default: true }) }, { titleKey: "label", itemLabel: "link", max: 12 }),
      footerServices: f.list("Footer service links", { label: f.text("Text", { required: true, max: 60 }), link: f.link("Opens", { required: true }), visible: f.toggle("Show", { default: true }) }, { titleKey: "label", itemLabel: "link", max: 12 }),
      legal: f.list("Legal links", { label: f.text("Text", { required: true, max: 40 }), link: f.link("Opens", { required: true }), visible: f.toggle("Show", { default: true }) }, { titleKey: "label", itemLabel: "link", max: 6 }),
    },
  },

  seo: {
    kind: "singleton",
    label: "Search engines (SEO)",
    singular: "Website SEO",
    permission: "content",
    description: "How your website appears on Google and when shared on WhatsApp or social media.",
    publicPath: () => "/",
    fields: {
      siteName: f.text("Website name", { required: true, max: 60 }),
      titleSuffix: f.text("Added after every page title", { max: 40, help: "For example:  | Swastam Interiors" }),
      defaultDescription: f.textarea("Default description", { required: true, max: 300, rows: 3, help: "Google shows about 150–160 characters." }),
      defaultImage: f.image("Default sharing image", { help: "Shown when a page has no image of its own. 1200 × 630 pixels." }),
      favicon: f.image("Browser tab icon", { help: "A square image, at least 512 × 512 pixels." }),
      home: f.group("Homepage", { title: f.text("Title shown in Google", { max: 80 }), description: f.textarea("Description shown in Google", { max: 300, rows: 3 }), image: f.image("Sharing image") }),
      allowIndexing: f.toggle("Allow search engines to list this website", { default: true, help: "Switching this off hides the whole website from Google." }),
    },
  },

  forms: {
    kind: "singleton",
    label: "Enquiry form",
    singular: "Enquiry form",
    permission: "settings",
    description: "The enquiry form on the contact page and project pages: its fields, choices and messages.",
    publicPath: () => "/contact/",
    fields: {
      inquiry: f.group("Enquiry form", {
        enabled: f.toggle("Accept enquiries through the website", { default: true, help: "When off, visitors see your phone number and WhatsApp instead." }),
        title: f.text("Form heading", { max: 80 }),
        submitLabel: f.text("Send button text", { max: 30 }),
        successMessage: f.textarea("Message after sending", { required: true, max: 300, rows: 2 }),
        notifyEmails: f.tags("Email new enquiries to", { max: 8, help: "Type an address and press Enter. Requires email to be set up on the server." }),
        fields: f.list(
          "Form fields",
          {
            key: f.select("Field", ["name", "phoneNumber", "email", "location", "projectType", "propertyType", "area", "budget", "message"].map((v) => ({ value: v, label: v })), { locked: true }),
            label: f.text("Label", { required: true, max: 60 }),
            placeholder: f.text("Hint inside the box", { max: 80 }),
            visible: f.toggle("Show", { default: true }),
            required: f.toggle("Required", { default: false }),
          },
          { titleKey: "label", itemLabel: "field", fixedItems: true, help: "Name and phone number are always shown and required, so we can reach every customer." }
        ),
        projectTypes: f.tags("Project type choices", { max: 20 }),
        propertyTypes: f.tags("Property type choices", { max: 20 }),
        budgetRanges: f.tags("Budget choices", { max: 20 }),
      }),
    },
  },

  // ── Collections ─────────────────────────────────────────────────────────────
  pages: {
    kind: "collection",
    label: "Pages",
    singular: "Page",
    permission: "content",
    description: "About, Contact, Careers and other pages — their headings, images, text blocks and search details.",
    titleField: "title",
    slugField: "slug",
    publicPath: (d) => (d.system && d.key ? systemPath(d.key) : `/${d.slug}/`),
    fields: {
      title: f.text("Page name", { required: true, max: 80 }),
      slug: f.slug("Page address", { required: true, help: "The part after swastaminteriors.com/ — for example: our-story" }),
      key: f.text("System page", { locked: true, hidden: true }),
      system: f.toggle("Built-in page", { locked: true, hidden: true }),
      hero: f.group("Top of the page", {
        eyebrow: f.text("Small heading", { max: 60 }),
        heading: f.text("Main heading", { max: 120 }),
        intro: f.textarea("Introduction", { max: 500, rows: 3 }),
        image: f.image("Banner image"),
      }),
      about: f.group(
        "About page details",
        {
          story: f.textarea("Our story", { max: 1200 }),
          storyMore: f.textarea("Our story (continued)", { max: 1200 }),
          highlights: f.list("Highlights", { text: f.text("Highlight", { required: true, max: 120 }) }, { titleKey: "text", itemLabel: "highlight", max: 8 }),
        },
        { showFor: ["about"] }
      ),
      careers: f.group(
        "Open positions",
        {
          roles: f.list("Roles", { title: f.text("Job title", { required: true, max: 80 }), location: f.text("Location", { max: 60 }), team: f.text("Team", { max: 60 }), description: f.textarea("Description", { max: 600, rows: 2 }) }, { titleKey: "title", itemLabel: "role", max: 30 }),
          note: f.textarea("Note under the list", { max: 400, rows: 2 }),
        },
        { showFor: ["careers"] }
      ),
      blocks: f.blocks("Page content", { help: "Add headings, text, images, galleries and buttons. For built-in pages these appear below the existing content." }),
      showInSitemap: f.toggle("List in the sitemap", { default: true }),
      seo: seoFields(),
    },
  },

  projects: {
    kind: "collection",
    label: "Projects",
    singular: "Project",
    permission: "content",
    description: "Completed interiors you want to show on the website.",
    titleField: "title",
    slugField: "slug",
    imageField: "cover",
    filters: ["category", "featured"],
    publicPath: (d, ctx) => `/projects/${ctx?.collectionSlug || "all"}/${d.slug}/`,
    fields: {
      title: f.text("Project name", { required: true, max: 100 }),
      slug: f.slug("Web address", { required: true }),
      collection: f.ref("Collection (website section)", "project-collections", { required: true, help: "Which group of projects this appears in on the website." }),
      category: f.select("Category", PROJECT_CATEGORIES, { required: true }),
      location: f.text("Location", { max: 100, help: "For example: Kakkanad, Kochi" }),
      propertyType: f.select("Property type", PROPERTY_TYPES),
      client: f.text("Client name (only with their permission)", { max: 100 }),
      area: f.text("Area", { max: 40, help: "For example: 1,200 sq.ft" }),
      duration: f.text("Duration", { max: 40, help: "For example: 6 weeks" }),
      year: f.text("Year completed", { max: 4 }),
      completionDate: f.date("Completion date (if known)"),
      summary: f.textarea("Short description", { max: 300, rows: 2, help: "One or two sentences shown on project cards." }),
      description: f.blocks("Full description"),
      cover: f.image("Cover image", { required: true }),
      gallery: f.images("Project photos", { help: "Drag to reorder. The first photo after the cover leads the gallery." }),
      beforeAfter: f.list("Before & after", { before: f.image("Before", { required: true }), after: f.image("After", { required: true }), caption: f.text("Caption", { max: 120 }) }, { itemLabel: "comparison", max: 10 }),
      featured: f.toggle("Featured project"),
      showOnHomepage: f.toggle("Show on the homepage"),
      seo: seoFields(),
    },
  },

  "project-collections": {
    kind: "collection",
    label: "Project collections",
    singular: "Project collection",
    permission: "content",
    description: "The groups your projects are organised into (for example: Modular Kitchens).",
    titleField: "title",
    slugField: "slug",
    imageField: "cover",
    publicPath: (d) => `/projects/${d.slug}/`,
    fields: {
      title: f.text("Collection name", { required: true, max: 80 }),
      slug: f.slug("Web address", { required: true }),
      short: f.text("Short name", { max: 40, help: "Used on buttons and filters." }),
      intro: f.textarea("Introduction", { max: 400, rows: 2 }),
      cover: f.image("Cover image", { required: true }),
      seo: seoFields(),
    },
  },

  services: {
    kind: "collection",
    label: "Services",
    singular: "Service",
    permission: "content",
    description: "The services you offer, each with its own page.",
    titleField: "title",
    slugField: "slug",
    imageField: "image",
    filters: ["group", "featured"],
    publicPath: (d) => `/services/${d.slug}/`,
    fields: {
      title: f.text("Service name", { required: true, max: 80 }),
      slug: f.slug("Web address", { required: true }),
      group: f.select("Group", SERVICE_GROUPS, { required: true }),
      summary: f.textarea("Short description", { required: true, max: 300, rows: 2 }),
      body: f.blocks("Detailed description"),
      includes: f.list("What's included", { text: f.text("Item", { required: true, max: 140 }) }, { titleKey: "text", itemLabel: "item", max: 20 }),
      benefits: f.list("Benefits", { title: f.text("Benefit", { required: true, max: 80 }), text: f.textarea("Description", { max: 300, rows: 2 }) }, { titleKey: "title", itemLabel: "benefit", max: 10 }),
      image: f.image("Main image", { required: true }),
      gallery: f.images("Gallery"),
      featured: f.toggle("Featured service"),
      showOnHomepage: f.toggle("Show on the homepage"),
      seo: seoFields(),
    },
  },

  manufacturing: {
    kind: "collection",
    label: "Manufacturing",
    singular: "Manufacturing step",
    permission: "content",
    description: "The steps in your manufacturing process (Pressing, CNC Cutting, Edge Banding, Boring).",
    titleField: "title",
    imageField: "image",
    publicPath: () => "/manufacturing/",
    fields: {
      title: f.text("Step name", { required: true, max: 60 }),
      short: f.textarea("Short description", { required: true, max: 200, rows: 2 }),
      detail: f.textarea("Detailed description", { max: 1000, rows: 4 }),
      diagram: f.select("Drawing shown when there is no photo", MANUFACTURING_DIAGRAMS),
      image: f.image("Photo", { help: "A real photo of this step in your facility. Without one, a simple drawing is shown." }),
      gallery: f.images("More photos", { max: 12 }),
    },
  },

  gallery: {
    kind: "collection",
    label: "Gallery",
    singular: "Gallery image",
    permission: "content",
    description: "Photos shown in the website gallery.",
    titleField: "caption",
    imageField: "image",
    filters: ["category", "featured"],
    publicPath: () => "/gallery/",
    fields: {
      image: f.image("Photo", { required: true }),
      category: f.ref("Category", "gallery-categories", { required: true }),
      caption: f.text("Caption", { max: 140 }),
      featured: f.toggle("Show on the homepage gallery"),
    },
  },

  "gallery-categories": {
    kind: "collection",
    label: "Gallery categories",
    singular: "Gallery category",
    permission: "content",
    description: "The filters visitors use in the gallery.",
    titleField: "name",
    slugField: "slug",
    publicPath: () => "/gallery/",
    fields: {
      name: f.text("Category name", { required: true, max: 40 }),
      slug: f.slug("Short code", { required: true, from: "name" }),
    },
  },

  blogs: {
    kind: "collection",
    label: "Journal (blog)",
    singular: "Article",
    permission: "content",
    description: "Articles in your journal.",
    titleField: "title",
    slugField: "slug",
    imageField: "image",
    filters: ["category", "featured"],
    publicPath: (d) => `/blogs/${d.slug}/`,
    fields: {
      title: f.text("Title", { required: true, max: 120 }),
      slug: f.slug("Web address", { required: true }),
      image: f.image("Featured image", { required: true }),
      excerpt: f.textarea("Short summary", { required: true, max: 300, rows: 2 }),
      content: f.blocks("Article", { required: true }),
      author: f.text("Author", { max: 80 }),
      category: f.ref("Category", "blog-categories"),
      tags: f.tags("Tags", { max: 12 }),
      publishDate: f.date("Publish date", { help: "Leave empty to show no date." }),
      featured: f.toggle("Feature this article"),
      related: f.list("Related links", { label: f.text("Text", { required: true, max: 80 }), link: f.link("Opens", { required: true }) }, { titleKey: "label", itemLabel: "link", max: 6 }),
      seo: seoFields(),
    },
  },

  "blog-categories": {
    kind: "collection",
    label: "Journal categories",
    singular: "Journal category",
    permission: "content",
    description: "Groups for your articles.",
    titleField: "name",
    slugField: "slug",
    publicPath: () => "/blogs/",
    fields: {
      name: f.text("Category name", { required: true, max: 40 }),
      slug: f.slug("Short code", { required: true, from: "name" }),
    },
  },

  testimonials: {
    kind: "collection",
    label: "Testimonials",
    singular: "Testimonial",
    permission: "content",
    description: "Words from real customers. Only add testimonials customers actually gave you.",
    titleField: "name",
    imageField: "photo",
    publicPath: () => "/testimonials/",
    fields: {
      name: f.text("Customer name", { required: true, max: 80 }),
      text: f.textarea("What they said", { required: true, max: 1200, rows: 5 }),
      role: f.text("Description", { max: 80, help: "For example: Homeowner, Kochi" }),
      projectType: f.text("Project type", { max: 60 }),
      photo: f.image("Photo (only with permission)"),
    },
  },

  faqs: {
    kind: "collection",
    label: "Questions & answers",
    singular: "Question",
    permission: "content",
    description: "Frequently asked questions shown on the FAQ page.",
    titleField: "question",
    publicPath: () => "/faq/",
    fields: {
      question: f.text("Question", { required: true, max: 200 }),
      answer: f.textarea("Answer", { required: true, max: 1500, rows: 4 }),
      showOnHomepage: f.toggle("Show on the homepage", { default: true }),
    },
  },
};

export function systemPath(key) {
  return { privacy: "/privacy/", terms: "/terms/" }[key] || `/${key}/`;
}

export const RESOURCE_KEYS = Object.keys(resources);
export const getResource = (key) => (Object.hasOwn(resources, key) ? resources[key] : null);
