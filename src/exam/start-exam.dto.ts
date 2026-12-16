import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class StartExamDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  certificationType: string;
}
