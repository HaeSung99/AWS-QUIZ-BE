import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { QuizAnswerDto } from '../../quiz/answer.dto';

/** 서버가 채점한다. isCorrect, correctAnswer, correctCount는 받지 않는다. */
export class RecordWorkbookAttemptDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  workbookId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  mode?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => QuizAnswerDto)
  answers: QuizAnswerDto[];
}
