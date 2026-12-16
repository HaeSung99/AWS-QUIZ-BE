import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

/** 채점·제출 공통. questionId는 문항 Mongo _id이고, selected는 정답 문자열과 같은 타입이다. */
export class QuizAnswerDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  questionId: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  selected?: string | null;
}

export class GradeQuizDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => QuizAnswerDto)
  answers: QuizAnswerDto[];
}
