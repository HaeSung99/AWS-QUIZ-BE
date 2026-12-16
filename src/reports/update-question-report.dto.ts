import { IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateQuestionReportDto {
  @IsOptional()
  @IsString()
  @MaxLength(20)
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  adminMemo?: string | null;
}
