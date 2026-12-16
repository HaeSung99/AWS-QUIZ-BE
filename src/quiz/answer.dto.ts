import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsString,
  MaxLength,
  Validate,
  ValidateNested,
} from 'class-validator';
import { SelectedValueConstraint } from './answer.validator';

/** 채점·제출 공통. questionId는 문항 Mongo _id다. selected는 문자열 또는 문자열 배열이다. */
export class QuizAnswerDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  questionId: string;

  @Validate(SelectedValueConstraint)
  selected?: string | string[] | null;
}

export class GradeQuizDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => QuizAnswerDto)
  answers: QuizAnswerDto[];
}
