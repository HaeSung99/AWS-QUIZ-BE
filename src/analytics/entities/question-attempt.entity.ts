import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('question_attempts')
@Index(['userId', 'questionCategory'])
@Index(['questionCategory', 'isCorrect'])
export class QuestionAttempt {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @Column({ type: 'varchar', length: 64, nullable: true })
  workbookId: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  certificationType: string | null;

  @Column({ type: 'varchar', length: 64 })
  questionId: string;

  @Column({ type: 'varchar', length: 100 })
  questionCategory: string;

  @Column({ type: 'varchar', length: 50 })
  difficulty: string;

  /** 단일 선택은 평문, 복수 선택은 JSON 배열 문자열. 기존 행은 평문이다. */
  @Column({ type: 'text', nullable: true })
  selectedAnswer: string | null;

  /** 단일 정답은 평문, 복수 정답은 JSON 배열 문자열. 기존 행은 평문이다. */
  @Column({ type: 'text' })
  correctAnswer: string;

  /** workbook, category, recommended, daily, exam, review. 기존 행은 null. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  mode: string | null;

  @Column()
  isCorrect: boolean;

  /** 한 번의 제출을 묶는 id. 기존 행은 null이고 scripts/backfill-submission-id.sql 로 채운다. */
  @Index()
  @Column({ type: 'varchar', length: 36, nullable: true })
  submissionId: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
