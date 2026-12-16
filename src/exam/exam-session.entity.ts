import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { DomainScore } from './score';

export type StoredExamResult = {
  questionId: string;
  selected: string | string[] | null;
  correctAnswer: string[];
  isCorrect: boolean;
  explanation: string;
  questionCategory: string;
};

@Entity('exam_sessions')
export class ExamSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column()
  userId: number;

  @Column({ type: 'varchar', length: 20 })
  certificationType: string;

  @Column({ type: 'simple-json' })
  questionIds: string[];

  @Column({ type: 'int' })
  requestedCount: number;

  @Column({ type: 'int' })
  durationMinutes: number;

  @Column({ type: 'datetime' })
  startedAt: Date;

  @Column({ type: 'datetime' })
  deadlineAt: Date;

  @Column({ type: 'datetime', nullable: true })
  submittedAt: Date | null;

  @Column({ type: 'boolean', default: false })
  timedOut: boolean;

  @Column({ type: 'varchar', length: 20, default: 'in_progress' })
  status: 'in_progress' | 'submitted';

  @Column({ type: 'int', nullable: true })
  correctCount: number | null;

  @Column({ type: 'int', nullable: true })
  totalCount: number | null;

  @Column({ type: 'int', nullable: true })
  scaledScore: number | null;

  @Column({ type: 'simple-json', nullable: true })
  domainScores: DomainScore[] | null;

  @Column({ type: 'simple-json', nullable: true })
  results: StoredExamResult[] | null;

  /** 관리자 응시는 문항 통계에 넣지 않는다. 세션 자체는 본인 기록으로 남긴다. */
  @Column({ type: 'boolean', default: false })
  statsExcluded: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
