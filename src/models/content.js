/**
 * Content models. Every CMS resource uses the same publishing structure:
 *
 *   draft      — what editors are working on (may be incomplete)
 *   published  — what the public website shows (always validated)
 *   status     — draft | published | unpublished
 *   draftRevision — increases on every save (prevents two people overwriting each other)
 *
 * Field-level validation lives in content/fields.js + content/resources.js.
 */
import mongoose from "mongoose";

const { Schema } = mongoose;

const contentSchema = (singleton) => {
  const s = new Schema(
    {
      draft: { type: Schema.Types.Mixed, default: {} },
      published: { type: Schema.Types.Mixed, default: null },
      status: { type: String, enum: ["draft", "published", "unpublished"], default: "draft", index: true },
      hasUnpublishedChanges: { type: Boolean, default: true },
      order: { type: Number, default: 0, index: true },
      draftRevision: { type: Number, default: 1 },
      publishedVersion: { type: Number, default: 0 },
      publishedAt: Date,
      publishedBy: { type: Schema.Types.ObjectId, ref: "AdminUser" },
      lastEditedBy: { type: Schema.Types.ObjectId, ref: "AdminUser" },
      /** Media assets referenced by draft or published content (safe-delete checks). */
      mediaRefs: { type: [Schema.Types.ObjectId], default: [], index: true },
      /** Stable identifier for seeded / built-in records (makes seeding re-runnable). */
      seedKey: { type: String },
      ...(singleton ? { singletonKey: { type: String, default: "main", unique: true } } : {}),
    },
    { timestamps: true, minimize: false }
  );
  s.index({ "published.slug": 1 });
  s.index({ "draft.slug": 1 });
  s.index({ seedKey: 1 }, { unique: true, partialFilterExpression: { seedKey: { $type: "string" } } });
  return s;
};

const make = (name, collection, singleton = false) =>
  mongoose.models[name] || mongoose.model(name, contentSchema(singleton), collection);

export const HomepageContent = make("HomepageContent", "homepage_content", true);
export const WebsiteSettings = make("WebsiteSettings", "website_settings", true);
export const Navigation = make("Navigation", "navigation", true);
export const SiteSEO = make("SiteSEO", "site_seo", true);
export const FormConfiguration = make("FormConfiguration", "form_configurations", true);
export const Page = make("Page", "pages");
export const Project = make("Project", "projects");
export const ProjectCollection = make("ProjectCollection", "project_collections");
export const Service = make("Service", "services");
export const ManufacturingProcess = make("ManufacturingProcess", "manufacturing_processes");
export const GalleryImage = make("GalleryImage", "gallery_images");
export const GalleryCategory = make("GalleryCategory", "gallery_categories");
export const Blog = make("Blog", "blogs");
export const BlogCategory = make("BlogCategory", "blog_categories");
export const Testimonial = make("Testimonial", "testimonials");
export const Faq = make("Faq", "faqs");

/** resource key → model */
export const contentModels = {
  homepage: HomepageContent,
  settings: WebsiteSettings,
  navigation: Navigation,
  seo: SiteSEO,
  forms: FormConfiguration,
  pages: Page,
  projects: Project,
  "project-collections": ProjectCollection,
  services: Service,
  manufacturing: ManufacturingProcess,
  gallery: GalleryImage,
  "gallery-categories": GalleryCategory,
  blogs: Blog,
  "blog-categories": BlogCategory,
  testimonials: Testimonial,
  faqs: Faq,
};

/** Snapshot of every published version (history / restore). */
const pageVersionSchema = new Schema(
  {
    resource: { type: String, required: true },
    docId: { type: Schema.Types.ObjectId, required: true },
    version: { type: Number, required: true },
    data: { type: Schema.Types.Mixed, required: true },
    title: String,
    publishedBy: { type: Schema.Types.ObjectId, ref: "AdminUser" },
    publishedByName: String,
  },
  { timestamps: true, minimize: false }
);
pageVersionSchema.index({ resource: 1, docId: 1, version: -1 }, { unique: true });
export const PageVersion = mongoose.models.PageVersion || mongoose.model("PageVersion", pageVersionSchema, "page_versions");
