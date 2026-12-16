import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * 이용자 문항 신고.
 * kind 기본값은 user_report. 나중에 AI 생성 문항 검수(ai_draft)를 같은 목록에 올릴 수 있다.
 */
@Entity('question_reports')
@Index(['userId', 'questionId', 'reportDate'], { unique: true })
export class QuestionReport {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @Index()
  @Column({ type: 'varchar', length: 64 })
  questionId: string;

  /** KST 날짜. 같은 사용자는 같은 문항을 하루에 한 번만 신고한다. */
  @Column({ type: 'date' })
  reportDate: string;

  @Column({ type: 'varchar', length: 32 })
  reason: string;

  @Column({ type: 'varchar', length: 300 })
  body: string;

  @Column({ type: 'text', nullable: true })
  selectedAnswer: string | null;

  @Index()
  @Column({ type: 'varchar', length: 20, default: 'open' })
  status: 'open' | 'fixed' | 'dismissed';

  @Column({ type: 'varchar', length: 32, default: 'user_report' })
  kind: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  adminMemo: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
