import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type ChildrenYorubaHFTRDocument = ChildrenYorubaHFTR & Document;

@Schema({ collection: 'childrenyorubahftrs', timestamps: true })
export class ChildrenYorubaHFTR {
  @Prop({ type: String, required: true })
  topic: string;

  @Prop({ type: String, required: true })
  lesson: string;

  @Prop({ type: Date, required: true })
  date: Date;

  @Prop({ type: String })
  objective?: string;

  @Prop({ type: String })
  memoryVerse?: string;

  @Prop()
  verse?: string;

  @Prop()
  introduction?: string;

  @Prop({ type: [String], default: [] })
  focus: string[];

  @Prop({ type: [String], default: [] })
  questions: string[];

  @Prop({ type: [String], default: [] })
  pointForAction?: string[];
}
export const ChildrenYorubaHFTRSchema =
  SchemaFactory.createForClass(ChildrenYorubaHFTR);
