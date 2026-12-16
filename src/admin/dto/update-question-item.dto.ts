import {
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ArrayMinSize,
  MaxLength,
  Validate,
} from 'class-validator';
import { AnswerValueConstraint } from '../../quiz/answer.validator';

// 관리자가 기존 문항의 일부 필드만 수정할 때 입력값을 검증하는 DTO입니다.
export class UpdateQuestionItemDto {
  /** 보내도 저장하지 않는다. 번호는 삭제 시에만 서버가 당긴다. */
  @IsOptional()
  @IsInt()
  @Min(1)
  questionNumber?: number;

  @IsOptional()
  @IsString()
  questionDescription?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(2)
  @IsString({ each: true })
  choices?: string[];

  /** 문자열 하나(기존) 또는 정답 문자열 배열. */
  @IsOptional()
  @Validate(AnswerValueConstraint)
  answer?: string | string[];

  @IsOptional()
  @IsString()
  hint?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  explanation?: string;

  @IsOptional()
  @IsString()
  difficulty?: string;

  @IsOptional()
  @IsString()
  questionCategory?: string;
}
