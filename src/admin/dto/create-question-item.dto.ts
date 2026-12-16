import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  Validate,
} from 'class-validator';
import { AnswerValueConstraint } from '../../quiz/answer.validator';

// 관리자가 문제집 안에 새 문항을 추가할 때 입력값을 검증하는 DTO입니다.
export class CreateQuestionItemDto {
  /** 프론트가 보내도 무시한다. 번호는 서버가 이어 붙인다. */
  @IsOptional()
  @IsInt()
  @Min(1)
  questionNumber?: number;

  @IsString()
  @IsNotEmpty()
  questionDescription: string;

  @IsArray()
  @ArrayMinSize(2)
  @IsString({ each: true })
  choices: string[];

  /** 문자열 하나(기존) 또는 정답 문자열 배열. */
  @Validate(AnswerValueConstraint)
  answer: string | string[];

  @IsOptional()
  @IsString()
  hint?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  explanation?: string;

  @IsString()
  @IsNotEmpty()
  difficulty: string;

  @IsString()
  @IsNotEmpty()
  questionCategory: string;
}
