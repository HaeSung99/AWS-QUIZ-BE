import {
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Validate,
} from 'class-validator';
import { SelectedValueConstraint } from '../quiz/answer.validator';

export class CreateQuestionReportDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  questionId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  reason: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  body: string;

  @IsOptional()
  @Validate(SelectedValueConstraint)
  selected?: string | string[] | null;
}
