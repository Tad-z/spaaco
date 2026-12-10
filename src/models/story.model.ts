import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type {
  IStory,
  IStoryDownload,
  IStoryFigure,
  IStoryLink,
  IStoryPhoto,
  IStoryVideo,
} from '../interfaces/story.interface.js';
import { contentPlugin } from './plugins/content.plugin.js';
import { seoSchema } from './schemas/common.schemas.js';

const subSchema = { _id: false, versionKey: false } as const;

const photoSchema = new Schema<IStoryPhoto>(
  {
    image: { type: Schema.Types.ObjectId, ref: 'Media', required: true },
    caption: { type: String, default: null, trim: true, maxlength: 300 },
  },
  subSchema
);

const videoSchema = new Schema<IStoryVideo>(
  {
    video: { type: Schema.Types.ObjectId, ref: 'Media', default: null },
    url: { type: String, default: null, trim: true, maxlength: 2048 },
    poster: { type: Schema.Types.ObjectId, ref: 'Media', default: null },
    caption: { type: String, default: null, trim: true, maxlength: 300 },
  },
  subSchema
);

const linkSchema = new Schema<IStoryLink>(
  {
    label: { type: String, required: true, trim: true, maxlength: 120 },
    url: { type: String, required: true, trim: true, maxlength: 2048 },
  },
  subSchema
);

const figureSchema = new Schema<IStoryFigure>(
  {
    label: { type: String, required: true, trim: true, maxlength: 80 },
    value: { type: Number, required: true, min: 0 },
  },
  subSchema
);

const downloadSchema = new Schema<IStoryDownload>(
  {
    document: { type: Schema.Types.ObjectId, ref: 'Media', required: true },
  },
  subSchema
);

/** A Responsible Business story and its ten sections (ADR-121). */
const storySchema = new Schema<IStory>(
  {
    // Story header
    title: { type: String, required: true, trim: true, maxlength: 200 },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    location: { type: String, default: null, trim: true, maxlength: 120 },
    causes: [{ type: Schema.Types.ObjectId, ref: 'Cause' }],
    coverImage: { type: Schema.Types.ObjectId, ref: 'Media', default: null },
    summary: { type: String, default: null, trim: true, maxlength: 300 },
    // Write-up: sanitised HTML; pull quotes are blockquotes.
    body: { type: String, default: null, maxlength: 50_000 },
    gallery: { type: [photoSchema], default: [] },
    videos: { type: [videoSchema], default: [] },
    links: { type: [linkSchema], default: [] },
    partners: [{ type: Schema.Types.ObjectId, ref: 'Partner' }],
    impact: { type: [figureSchema], default: [] },
    people: [{ type: Schema.Types.ObjectId, ref: 'Person' }],
    downloads: { type: [downloadSchema], default: [] },
    // Sharing and search
    seo: { type: seoSchema, default: () => ({}) },
  },
  { timestamps: true, strict: 'throw' }
);

storySchema.plugin(contentPlugin, { source: 'title' });

storySchema.index({ status: 1, startDate: -1 });
storySchema.index({ people: 1, status: 1 });

export const Story: Model<IStory> = model<IStory>('Story', storySchema);
