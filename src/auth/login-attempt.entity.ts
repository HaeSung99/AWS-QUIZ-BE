import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('login_attempts')
@Index(['ip', 'createdAt'])
export class LoginAttempt {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 128 })
  ip: string;

  @Column({ length: 255 })
  email: string;

  @CreateDateColumn()
  createdAt: Date;
}
