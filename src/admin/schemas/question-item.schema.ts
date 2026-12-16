import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { Question } from './question.schema';

export type QuestionItemDocument = HydratedDocument<QuestionItem>;

@Schema({ timestamps: true, collection: 'question_items' })
export class QuestionItem {
  @Prop({
    type: Types.ObjectId,
    ref: Question.name,
    required: true,
    index: true,
  })
  questionId: Types.ObjectId;

  @Prop({ required: true, min: 1 })
  questionNumber: number;

  @Prop({ required: true, trim: true })
  questionDescription: string;

  @Prop({ type: [String], required: true })
  choices: string[];

  /**
   * 기존 문항은 문자열, 복수 정답은 문자열 배열.
   * 읽을 때는 항상 배열로 맞춘다.
   */
  @Prop({ type: MongooseSchema.Types.Mixed, required: true })
  answer: string | string[];

  @Prop({ trim: true })
  hint?: string;

  /** 채점 후에만 내려 주는 해설. 공개 문항 응답에는 넣지 않는다. */
  @Prop({ trim: true })
  explanation?: string;

  @Prop({ required: true, trim: true })
  difficulty: string;

  @Prop({ required: true, trim: true })
  questionCategory: string;
}

export const QuestionItemSchema = SchemaFactory.createForClass(QuestionItem);
